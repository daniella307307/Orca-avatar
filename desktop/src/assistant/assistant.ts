import { randomUUID } from 'node:crypto';
import {
  CHAT_MODELS,
  CHAT_PROVIDERS,
  type ChatPageSendResult,
  type ChatProvider,
  type OpenRouterModelsResult,
  RETENTION_DAYS,
  type AssistantStatus,
  type ChatEvent,
  type ChatModel,
  type ChatSendResult,
  type RetentionDays,
  type SaveKeyResult,
  type SetModelResult,
} from '../../../src/platform/contract';
import { displayName, displayTwinName, parseProfile, PROFILE_KEY } from '../../../src/me/model';
import { MODE_LABELS } from '../../../src/context/model';
import { DREAMS_KEY } from '../../../src/modules/dreams/model';
import type { WardrobeItem } from '../../../src/wardrobe/types';
import type { AppCategoryReader } from '../context/appCategory';
import type { Context } from '../context/context';
import type { MemoryService } from '../context/memory';
import type { VscodeShare } from '../context/vscodeShare';
import type { Focus } from '../focus/focus';
import type { Kv } from '../state/db';
import { clientStream, createClaudeProvider, DEFAULT_MODEL } from './claude';
import type { Credentials, SavedSecret } from './credentials';
import { createDreamsEditor } from './dreams';
import { createEngine, type ConversationEngine, type NoProvider } from './engine';
import type { ConversationTable } from './history';
import type { Names, Prefix, TurnMode } from './prompt';
import { createOpenRouterProvider, listFreeModels, type Fetch } from './openrouter';
import { ProviderError, type Provider } from './provider';
import type { ToolDeps } from './tools';
import { createWardrobeEditor } from './wardrobe';

const KEYS = {
  model: 'shell.assistant.model',
  retention: 'shell.assistant.retention-days',
  provider: 'shell.assistant.provider',
  openRouterModel: 'shell.assistant.openrouter.model',
} as const;

/** The OpenRouter key, encrypted by the keyring. A `shell.*` key: pages can never read it. */
export const OPENROUTER_KEY = 'shell.assistant.openrouter.key';

/** Anything printable with no spaces, and not an Anthropic key pasted in the wrong place. Its exact shape is OpenRouter's to change. */
const OPENROUTER_KEY_SHAPE = /^(?!sk-ant-)[\x21-\x7e]{8,512}$/;

export const DEFAULT_RETENTION: RetentionDays = 30;

/** How old the free list may be when a turn checks that a model picked without `:free` in its id is still free. */
export const FREE_CHECK_MS = 60 * 60 * 1000;

/** Retention is checked this often while ORCA runs, so a conversation goes within the hour after its time is up, chat or no chat. */
export const PRUNE_EVERY_MS = 60 * 60 * 1000;

const isChatModel = (v: unknown): v is ChatModel => CHAT_MODELS.includes(v as ChatModel);
const isChatProvider = (v: unknown): v is ChatProvider => CHAT_PROVIDERS.includes(v as ChatProvider);
const isRetention = (v: unknown): v is RetentionDays => RETENTION_DAYS.includes(v as RetentionDays);

/** The names from the profile the Me page keeps, read the way the page reads them. */
export function profileNames(stored: string | null): Names {
  let state: unknown = null;
  try {
    state = (JSON.parse(stored ?? 'null') as { state?: unknown } | null)?.state ?? null;
  } catch {
    // A damaged value reads as an empty profile.
  }
  const profile = parseProfile(state);
  return { twin: displayTwinName(profile), person: displayName(profile) || null };
}

export interface AssistantDeps {
  readonly kv: Kv;
  readonly conversations: ConversationTable;
  readonly prefix: Prefix;
  readonly credentials: Credentials;
  /** The e2e and RAM runs answer from a script instead of Claude; nothing leaves the machine. */
  readonly scripted: Provider | null;
  readonly openRouter: {
    readonly key: SavedSecret;
    /** OpenRouter's API, or the e2e's local fake. */
    readonly baseUrl: string;
    readonly fetch?: Fetch;
  };
  readonly reminders: ToolDeps['reminders'];
  readonly openWorld: ToolDeps['openWorld'];
  readonly context: Context;
  readonly appCategory: Pick<AppCategoryReader, 'current'>;
  /** Text from VS Code, waiting for the person to send it. */
  readonly share: Pick<VscodeShare, 'pending' | 'take' | 'restore'>;
  readonly focus: Focus;
  readonly memory: MemoryService;
  /** The wardrobe's catalogue as this build has it, private items included. Her wardrobe tools name pieces from it. */
  readonly wardrobeItems: readonly WardrobeItem[];
  /** Main's write of a shared value, to every window. */
  readonly update: (key: string, value: string) => void;
  /** A dream came true: her celebration and a history entry. */
  readonly celebrate: () => void;
  readonly emit: (event: ChatEvent) => void;
  readonly clock?: () => number;
}

/**
 * Chat as main runs it: the engine, the credentials and the chat settings, behind the calls pages
 * may make. Every answer is built from `AssistantStatus` and chat views, which hold no key.
 */
export interface Assistant {
  readonly engine: ConversationEngine;
  send(raw: unknown, mode: TurnMode): ChatSendResult;
  /** A chat page's send, with the id of the text from VS Code it showed waiting. Nothing is sent unless that text still waits. */
  sendWithShare(raw: unknown, mode: TurnMode, shareId: unknown): ChatPageSendResult;
  /** Finds credentials, prunes old conversations, and keeps pruning every hour. */
  start(): Promise<void>;
  /** Ends the hourly pruning, at quit. */
  stop(): void;
  /** Deletes conversations past the retention setting now, as when the machine wakes from sleep. */
  prune(): void;
  status(): Promise<AssistantStatus>;
  saveKey(raw: unknown): Promise<SaveKeyResult>;
  removeKey(): Promise<AssistantStatus>;
  setRetention(raw: unknown): Promise<AssistantStatus>;
  setModel(raw: unknown): Promise<SetModelResult>;
  setProvider(raw: unknown): Promise<AssistantStatus>;
  saveOpenRouterKey(raw: unknown): Promise<SaveKeyResult>;
  removeOpenRouterKey(): Promise<AssistantStatus>;
  openRouterModels(): Promise<OpenRouterModelsResult>;
  setOpenRouterModel(raw: unknown): Promise<SetModelResult>;
}

export function createAssistant(deps: AssistantDeps): Assistant {
  const { kv, credentials, clock = Date.now } = deps;
  const openRouterKey = deps.openRouter.key;

  const model = (): ChatModel => {
    const stored = kv.get(KEYS.model);
    return isChatModel(stored) ? stored : DEFAULT_MODEL;
  };
  const chosen = (): ChatProvider => (kv.get(KEYS.provider) === 'openrouter' ? 'openrouter' : 'claude');
  const openRouterModel = (): string | null => kv.get(KEYS.openRouterModel);
  /** The model a new conversation is bound to. A different provider is a different model, so a switch starts a new chat. */
  const binding = (): string => (chosen() === 'openrouter' ? `openrouter:${openRouterModel() ?? ''}` : model());
  /** The free models in the list main last fetched, and when: the only ones a page may pick, and what a turn checks against. */
  let offered: { readonly ids: ReadonlySet<string>; readonly at: number } | null = null;
  const fetchFreeList = async (signal?: AbortSignal): Promise<OpenRouterModelsResult> => {
    const listed = await listFreeModels({ baseUrl: deps.openRouter.baseUrl, fetch: deps.openRouter.fetch, signal });
    if (listed.ok) offered = { ids: new Set(listed.models.map((m) => m.id)), at: clock() };
    return listed;
  };
  /**
   * Refuses a request to a model that may have stopped being free. A `:free` id is free by name and costs no check. Any other
   * is looked up in the free list, fetched again once it is an hour old, so a price set after the pick is caught within the hour.
   */
  const confirmFree = async (id: string, signal: AbortSignal): Promise<void> => {
    if (id.endsWith(':free')) return;
    if (offered === null || clock() - offered.at >= FREE_CHECK_MS) {
      const listed = await fetchFreeList(signal);
      if (signal.aborted) throw new ProviderError('stopped', 'stopped');
      if (!listed.ok) throw new ProviderError(listed.problem, 'the free model list could not be fetched');
    }
    if (!offered?.ids.has(id)) throw new ProviderError('not-free', 'the chosen model is no longer free');
  };
  const freeOnly = (id: string, provider: Provider): Provider => ({
    async reply(request, options) {
      await confirmFree(id, options.signal);
      return provider.reply(request, options);
    },
  });
  const retentionDays = (): RetentionDays => {
    const days = Number(kv.get(KEYS.retention));
    return isRetention(days) ? days : DEFAULT_RETENTION;
  };

  let providers: { readonly access: unknown; readonly model: string; readonly provider: Provider } | null = null;
  const cached = (access: unknown, id: string, make: () => Provider): Provider => {
    if (providers && providers.access === access && providers.model === id) return providers.provider;
    providers = { access, model: id, provider: make() };
    return providers.provider;
  };
  const provider = (): Provider | NoProvider => {
    if (deps.scripted) return deps.scripted;
    if (chosen() === 'openrouter') {
      const key = openRouterKey.read();
      if (key === null) return 'no-credentials';
      const id = openRouterModel();
      if (id === null) return 'no-model';
      return cached(key, binding(), () => freeOnly(id, createOpenRouterProvider({ model: id, key, baseUrl: deps.openRouter.baseUrl, fetch: deps.openRouter.fetch })));
    }
    const client = credentials.client();
    if (!client) {
      // Credentials may have appeared since (a key in the environment of a restarted session, `ant auth login`): look again for next time.
      void credentials.refresh();
      return 'no-credentials';
    }
    return cached(client, model(), () => createClaudeProvider({ model: model(), stream: clientStream(client) }));
  };

  const engine = createEngine({
    table: deps.conversations,
    prefix: deps.prefix,
    model: binding,
    provider,
    names: () => profileNames(kv.get(PROFILE_KEY)),
    tools: {
      reminders: deps.reminders,
      dreams: createDreamsEditor({ read: () => kv.get(DREAMS_KEY), write: (v) => deps.update(DREAMS_KEY, v), celebrate: deps.celebrate, newId: randomUUID, clock }),
      wardrobe: createWardrobeEditor({ items: deps.wardrobeItems, read: (key) => kv.get(key), write: deps.update }),
      openWorld: deps.openWorld,
      context: { setMode: (mode) => deps.context.setMode(mode, 'tool') },
      focus: {
        start: (minutes) => deps.focus.start(minutes, 'tool'),
        end: () => {
          const ended = deps.focus.state().state === 'on';
          deps.focus.end('tool');
          return { ended };
        },
      },
      memory: deps.memory,
    },
    notes: () => {
      const noted = deps.context.noted();
      return {
        mode: noted && { label: MODE_LABELS[noted.mode], since: noted.since },
        app: deps.context.paused('context') ? null : deps.appCategory.current(),
        // A pause on context keeps her note free of it; the session itself keeps running and showing.
        focus: deps.context.paused('context') ? null : deps.focus.note(),
        guessMood: deps.context.privacy().guessMood,
        memory: deps.memory.note(),
      };
    },
    retentionDays,
    emit: deps.emit,
    clock,
  });

  const status = (): AssistantStatus => ({
    provider: chosen(),
    credentials: deps.scripted ? 'scripted' : credentials.source(),
    keySaved: credentials.keySaved(),
    keyring: credentials.keyringUsable(),
    retentionDays: retentionDays(),
    model: model(),
    openRouter: { keySaved: openRouterKey.saved(), model: openRouterModel() },
  });

  /**
   * Runs a settings change. If it changed the model new conversations are bound to, a reply still running is stopped, so it
   * settles in the chat it belongs to, and then the chat shown starts over.
   */
  const rebinding = async (change: () => void) => {
    const before = binding();
    change();
    if (binding() !== before) await engine.refresh();
  };

  const fresh = async () => {
    await credentials.refresh();
    return status();
  };

  /** A failed prune is logged and the next check tries again: thrown from a timer, it would be an uncaught error in main. */
  const prune = () => {
    try {
      engine.prune();
    } catch (error) {
      console.error('[orca] old conversations could not be deleted', error);
    }
  };
  let pruning: ReturnType<typeof setInterval> | undefined;

  return {
    engine,
    send: (raw, mode) => (typeof raw === 'string' ? engine.send(raw, mode) : { ok: false, error: 'empty' }),
    sendWithShare(raw, mode, shareId) {
      if (typeof raw !== 'string') return { ok: false, error: 'empty' };
      const waiting = deps.share.pending();
      if (waiting === null || waiting.id !== shareId) return { ok: false, error: 'share-changed' };
      // Taken first: a turn that cannot start settles at once, and its restore must find the text already out of the way.
      const taken = deps.share.take(waiting.id);
      const restore = () => {
        if (taken) deps.share.restore(taken);
      };
      // A message that could not be answered goes back to the input, and the text that went with it goes back to waiting.
      const sent = engine.send(raw, mode, taken, restore);
      if (!sent.ok) restore();
      return sent;
    },
    async start() {
      prune();
      clearInterval(pruning);
      pruning = setInterval(prune, PRUNE_EVERY_MS);
      await credentials.refresh();
    },
    stop() {
      clearInterval(pruning);
      pruning = undefined;
    },
    prune,
    status: fresh,
    async saveKey(raw) {
      const saved = credentials.saveKey(raw);
      return saved.ok ? { ok: true, status: await fresh() } : saved;
    },
    async removeKey() {
      credentials.removeKey();
      return fresh();
    },
    async setRetention(raw) {
      if (isRetention(raw)) {
        kv.set(KEYS.retention, String(raw));
        prune();
      }
      return fresh();
    },
    async setModel(raw) {
      if (!isChatModel(raw)) return { ok: false, error: 'bad-model' };
      await rebinding(() => (raw === DEFAULT_MODEL ? kv.remove(KEYS.model) : kv.set(KEYS.model, raw)));
      return { ok: true, status: await fresh() };
    },
    async setProvider(raw) {
      if (isChatProvider(raw)) await rebinding(() => (raw === 'claude' ? kv.remove(KEYS.provider) : kv.set(KEYS.provider, raw)));
      return fresh();
    },
    async saveOpenRouterKey(raw) {
      const key = typeof raw === 'string' ? raw.trim() : '';
      if (!OPENROUTER_KEY_SHAPE.test(key)) return { ok: false, error: 'bad-key' };
      const saved = openRouterKey.save(key);
      if (!saved.ok) return saved;
      console.info('[orca] saved an OpenRouter key, encrypted with the OS keyring');
      return { ok: true, status: await fresh() };
    },
    async removeOpenRouterKey() {
      openRouterKey.remove();
      console.info('[orca] removed the saved OpenRouter key');
      return fresh();
    },
    openRouterModels: () => fetchFreeList(),
    async setOpenRouterModel(raw) {
      if (typeof raw !== 'string' || !offered?.ids.has(raw)) return { ok: false, error: 'bad-model' };
      await rebinding(() => kv.set(KEYS.openRouterModel, raw));
      return { ok: true, status: await fresh() };
    },
  };
}
