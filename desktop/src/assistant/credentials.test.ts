// @vitest-environment node
import type Anthropic from '@anthropic-ai/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDatabase, type Database } from '../state/db';
import { createCredentials, SAVED_KEY, type CredentialDeps, type Keyring } from './credentials';

/** A made-up key in the real shape. Never a real credential. */
const KEY = 'sk-ant-test-0000-not-a-real-key-ABCDEFGH';

/** Stands in for the OS keyring: reversible, and never the plain text. */
const fakeKeyring = (usable = true): Keyring => ({
  usable: () => usable,
  encrypt: (plain) => Buffer.from(`enc:${[...plain].reverse().join('')}`),
  decrypt: (cipher) => {
    const text = cipher.toString();
    if (!text.startsWith('enc:')) throw new Error('not ours');
    return [...text.slice(4)].reverse().join('');
  },
});

let db: Database;
let made: (string | undefined)[];
const log = { info: vi.fn(), warn: vi.fn() };

const credentials = (over: Partial<CredentialDeps> = {}) =>
  createCredentials({
    kv: db.kv,
    keyring: fakeKeyring(),
    env: {},
    hasProfile: async () => false,
    makeClient: (apiKey) => {
      made.push(apiKey);
      return { made: made.length } as unknown as Anthropic;
    },
    log,
    ...over,
  });

beforeEach(() => {
  db = openDatabase(':memory:');
  made = [];
  log.info.mockClear();
  log.warn.mockClear();
});
afterEach(() => db.close());

describe('where her Claude access comes from', () => {
  it('first the environment, with the zero-argument client', async () => {
    const c = credentials({ env: { ANTHROPIC_API_KEY: 'from-the-environment' }, hasProfile: async () => true });
    c.saveKey(KEY);
    expect(await c.refresh()).toBe('environment');
    expect(c.client()).not.toBeNull();
    expect(made).toEqual([undefined]);
    expect(await credentials({ env: { ANTHROPIC_AUTH_TOKEN: 'token' } }).refresh()).toBe('environment');
    // A blank variable does not count: the saved key is next.
    expect(await credentials({ env: { ANTHROPIC_API_KEY: '  ' } }).refresh()).toBe('saved-key');
  });

  it('then the key saved in ORCA, ahead of an `ant auth login` profile', async () => {
    // A sign-in that has gone stale must not hide the key pasted to replace it.
    const c = credentials({ hasProfile: async () => true });
    c.saveKey(KEY);
    expect(await c.refresh()).toBe('saved-key');
    const client = c.client();
    expect(c.client()).toBe(client);
    expect(made).toEqual([KEY]);
  });

  it('then an `ant auth login` profile, with the zero-argument client', async () => {
    const c = credentials({ hasProfile: async () => true });
    expect(await c.refresh()).toBe('profile');
    c.client();
    expect(made).toEqual([undefined]);
  });

  it('otherwise none, and no client', async () => {
    const c = credentials();
    expect(await c.refresh()).toBe('none');
    expect(c.client()).toBeNull();
    expect(made).toEqual([]);
  });

  it('skips a profile that cannot be read, without logging its contents', async () => {
    const c = credentials({ hasProfile: async () => Promise.reject(new Error('failed to parse config file /home/x/.config/anthropic/configs/default.json')) });
    expect(await c.refresh()).toBe('none');
    expect(log.warn).toHaveBeenCalledWith('[orca] the Anthropic profile could not be read (Error)');
  });
});

describe('a key pasted in Settings', () => {
  it('is stored encrypted, never as plain text', async () => {
    const c = credentials();
    expect(c.saveKey(`  ${KEY}\n`)).toEqual({ ok: true });
    expect(c.keySaved()).toBe(true);
    const stored = db.kv.get(SAVED_KEY)!;
    expect(stored).not.toContain(KEY);
    expect(Buffer.from(stored, 'base64').toString()).not.toContain(KEY);
  });

  it('is refused without a real keyring, and nothing is stored', () => {
    const c = credentials({ keyring: fakeKeyring(false) });
    expect(c.saveKey(KEY)).toEqual({ ok: false, error: 'no-keyring' });
    expect(c.keySaved()).toBe(false);
    expect(db.kv.entries()).toEqual([]);
  });

  it('is refused when it is not shaped like a key', () => {
    const c = credentials();
    for (const bad of ['', 'hello', 'sk-ant-', 'sk-ant-has spaces in it', 42, null]) expect(c.saveKey(bad)).toEqual({ ok: false, error: 'bad-key' });
    expect(c.keySaved()).toBe(false);
  });

  it('can be removed, which ends its client', async () => {
    const c = credentials();
    c.saveKey(KEY);
    await c.refresh();
    c.removeKey();
    expect(await c.refresh()).toBe('none');
    expect(c.client()).toBeNull();
    expect(db.kv.get(SAVED_KEY)).toBeNull();
  });

  it('that no longer decrypts counts as none, and says how to fix it', async () => {
    db.kv.set(SAVED_KEY, Buffer.from('garbage').toString('base64'));
    const c = credentials();
    expect(await c.refresh()).toBe('none');
    expect(c.keySaved()).toBe(true);
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('remove it and save it again'));
  });
});
