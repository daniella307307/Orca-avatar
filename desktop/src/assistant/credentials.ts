import Anthropic from '@anthropic-ai/sdk';
import type { CredentialSource, SaveKeyError } from '../../../src/platform/contract';
import type { Kv } from '../state/db';

/** The OS keyring, through Electron's `safeStorage` in the app and a fake in tests. */
export interface Keyring {
  /** True only with a real keyring behind it. Chromium's plain-text fallback does not count. */
  usable(): boolean;
  encrypt(plain: string): Buffer;
  decrypt(cipher: Buffer): string;
}

/** Credential sources the client finds without arguments: an environment variable, then an `ant auth login` profile. */
export interface Ambient {
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Whether the SDK finds a profile (its own `loadConfig`, which reads files and never the network). */
  readonly hasProfile: () => Promise<boolean>;
}

export interface CredentialDeps extends Ambient {
  readonly kv: Kv;
  readonly keyring: Keyring;
  /** No key: the zero-argument client, which finds its own credentials. A key: the key pasted in Settings. */
  readonly makeClient?: (apiKey?: string) => Anthropic;
  readonly log?: Pick<Console, 'info' | 'warn'>;
}

export interface Credentials {
  /** Looks again, in order: environment, the key saved in ORCA, an `ant auth login` profile. */
  refresh(): Promise<CredentialSource>;
  source(): CredentialSource;
  /** A client for the current source, built once per source; null with none. */
  client(): Anthropic | null;
  keySaved(): boolean;
  keyringUsable(): boolean;
  /** Encrypts and stores a pasted key. Refused without a real keyring: the key would sit on disk in plain text. */
  saveKey(raw: unknown): { ok: true } | { ok: false; error: SaveKeyError };
  removeKey(): void;
}

/** The saved key, encrypted by the keyring, base64. A `shell.*` key: pages can never read it. */
export const SAVED_KEY = 'shell.assistant.key';

/** One key, encrypted by the OS keyring, in one `shell.*` row. Pages can never read it, and nothing here logs it. */
export interface SavedSecret {
  /** The key, or null when none is saved or it no longer decrypts. */
  read(): string | null;
  saved(): boolean;
  /** Refused without a real keyring: the key would sit on disk in plain text. */
  save(key: string): { ok: true } | { ok: false; error: 'no-keyring' };
  remove(): void;
}

export function savedSecret(kv: Kv, keyring: Keyring, row: string, log: Pick<Console, 'warn'> = console): SavedSecret {
  return {
    read() {
      const stored = kv.get(row);
      if (stored === null) return null;
      try {
        return keyring.decrypt(Buffer.from(stored, 'base64'));
      } catch (error) {
        log.warn(`[orca] the saved key in ${row} could not be decrypted (${error instanceof Error ? error.name : 'unknown error'}); remove it and save it again`);
        return null;
      }
    },
    saved: () => kv.get(row) !== null,
    save(key) {
      if (!keyring.usable()) return { ok: false, error: 'no-keyring' };
      kv.set(row, keyring.encrypt(key).toString('base64'));
      return { ok: true };
    },
    remove: () => kv.remove(row),
  };
}

/** The shape of an Anthropic API key. Checked before anything is stored; the key itself is never echoed. */
const API_KEY = /^sk-ant-[A-Za-z0-9_-]{8,256}$/;

const ENV_VARS = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'] as const;

const defaultClient = (apiKey?: string) => (apiKey === undefined ? new Anthropic() : new Anthropic({ apiKey }));

/** Where her Claude access comes from. Lives in main: no key, saved or found, is ever sent to a page or logged. */
export function createCredentials({ kv, keyring, env, hasProfile, makeClient = defaultClient, log = console }: CredentialDeps): Credentials {
  let source: CredentialSource = 'none';
  let built: { readonly source: CredentialSource; readonly client: Anthropic } | null = null;
  const secret = savedSecret(kv, keyring, SAVED_KEY, log);
  const savedKey = secret.read;

  async function resolve(): Promise<CredentialSource> {
    if (ENV_VARS.some((name) => env[name]?.trim())) return 'environment';
    // A key pasted into ORCA is meant for ORCA, so it comes before a sign-in that may have gone stale.
    if (savedKey() !== null) return 'saved-key';
    try {
      if (await hasProfile()) return 'profile';
    } catch (error) {
      log.warn(`[orca] the Anthropic profile could not be read (${error instanceof Error ? error.name : 'unknown error'})`);
    }
    return 'none';
  }

  return {
    async refresh() {
      const next = await resolve();
      if (next !== source) {
        source = next;
        built = null;
        log.info(`[orca] Claude access: ${source}`);
      }
      return source;
    },
    source: () => source,
    client() {
      if (source === 'none' || source === 'scripted') return null;
      if (built?.source !== source) {
        const key = source === 'saved-key' ? savedKey() : undefined;
        if (key === null) return null;
        built = { source, client: makeClient(key) };
      }
      return built.client;
    },
    keySaved: secret.saved,
    keyringUsable: () => keyring.usable(),
    saveKey(raw) {
      const key = typeof raw === 'string' ? raw.trim() : '';
      if (!API_KEY.test(key)) return { ok: false, error: 'bad-key' };
      const saved = secret.save(key);
      if (!saved.ok) return saved;
      built = null;
      log.info('[orca] saved an API key, encrypted with the OS keyring');
      return { ok: true };
    },
    removeKey() {
      secret.remove();
      built = null;
      log.info('[orca] removed the saved API key');
    },
  };
}
