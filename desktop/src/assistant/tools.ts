import type Anthropic from '@anthropic-ai/sdk';
import { REMINDER_TEXT_MAX, type AddReminderResult, type SetModeResult, type Reminder, type ReminderError, type WorldRoute } from '../../../src/platform/contract';
import { MEMORY_KINDS, MEMORY_PROBLEMS, MEMORY_TEXT_MAX, isMemoryKind, type MemoryKind } from '../../../src/context/memory';
import { MODE_LABELS, MODES, type Mode } from '../../../src/context/model';
import { FOCUS_MINUTES, parseFocusInput } from '../../../src/focus/model';
import type { MemoryService } from '../context/memory';
import type { DreamsEditor } from './dreams';
import { localIso, parseInstant, shortTime } from './time';
import type { WardrobeEditor } from './wardrobe';

/** What her tools act on. Main gives the real reminders, dreams, wardrobe and world; tests give fakes. */
export interface ToolDeps {
  /** The 4c reminders module: `add` runs the same checks as the inbox form. */
  readonly reminders: { add(raw: unknown): AddReminderResult; list(): readonly Reminder[] };
  readonly dreams: DreamsEditor;
  readonly wardrobe: WardrobeEditor;
  readonly openWorld: (route: WorldRoute) => void;
  readonly context: { setMode(mode: Mode | null): SetModeResult };
  /** A timer you asked for, like reminders: it works while context is paused. */
  readonly focus: { start(minutes: number | null): void; end(): { ended: boolean } };
  readonly memory: Pick<MemoryService, 'remember' | 'forget'>;
}

/** A tool's answer: JSON for the model, and the line the chat shows when it did something. */
export interface ToolOutcome {
  readonly content: unknown;
  readonly isError: boolean;
  readonly note: string | null;
  readonly memoryId?: number;
  readonly closesConversation?: true;
}

interface Tool {
  readonly definition: Anthropic.Beta.BetaTool;
  /** Null when the input does not match the schema: the tool does not run. */
  execute(raw: unknown, deps: ToolDeps): ToolOutcome | null;
}

/** Strict tools stream their input as it is generated, so the server no longer validates it: every input is parsed here before a tool runs. */
function defineTool<I>(
  definition: Omit<Anthropic.Beta.BetaTool, 'strict' | 'eager_input_streaming'>,
  parse: (raw: Readonly<Record<string, unknown>>) => I | null,
  run: (input: I, deps: ToolDeps) => ToolOutcome,
): Tool {
  const keys = Object.keys(definition.input_schema.properties ?? {}).sort();
  return {
    definition: { ...definition, strict: true, eager_input_streaming: true },
    execute(raw, deps) {
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
      const record = raw as Record<string, unknown>;
      // additionalProperties: false, and every property is required.
      if (Object.keys(record).sort().join() !== keys.join()) return null;
      const input = parse(record);
      return input === null ? null : run(input, deps);
    },
  };
}

const ok = (content: unknown, note: string | null): ToolOutcome => ({ content, isError: false, note });
const failed = (content: unknown): ToolOutcome => ({ content, isError: true, note: null });
const integer = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) ? v : null);
const text = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** Main's refusal codes, worded for the model so it can explain them. */
const REMINDER_PROBLEMS: Readonly<Record<ReminderError, string>> = {
  empty: 'The reminder text was empty.',
  'too-long': `The text is longer than ${REMINDER_TEXT_MAX} characters.`,
  'bad-time': 'The time was not an RFC 3339 date-time with an offset.',
  past: 'That time has already passed.',
  'too-far': 'That is more than a year ahead.',
  'too-many': '100 reminders are already waiting; one has to be deleted in the Inbox first.',
};

const asSeen = (r: Pick<Reminder, 'text' | 'dueAt'>) => ({ text: r.text, due: localIso(r.dueAt) });

const addReminder = defineTool(
  {
    name: 'add_reminder',
    description:
      'Set a reminder. At the given time ORCA shows a desktop notification with the text, even if every ORCA window is closed, and it appears in the Inbox. ' +
      'Call this when the person asks to be reminded of something and you know what and when. Work out `due` from the local time in the latest context note; if the time is unclear, ask instead of guessing.',
    input_schema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: `What to remind them of, as a short line in their words, such as "Call Mum". At most ${REMINDER_TEXT_MAX} characters.` },
        due: { type: 'string', format: 'date-time', description: 'When, as an RFC 3339 date-time with the local UTC offset, such as 2026-12-11T15:30:00+01:00.' },
      },
      required: ['text', 'due'],
      additionalProperties: false,
    },
  },
  (r) => {
    const t = text(r['text']);
    const due = text(r['due']);
    return t === null || due === null ? null : { text: t, due };
  },
  (input, { reminders }) => {
    // The 4c module checks text and time exactly as it does for the inbox form; an unreadable time is its `bad-time`.
    const result = reminders.add({ text: input.text, dueAt: parseInstant(input.due) ?? Number.NaN });
    if (!result.ok) return failed({ ok: false, error: result.error, detail: REMINDER_PROBLEMS[result.error] });
    return ok({ ok: true, reminder: asSeen(result.reminder) }, `Reminder set for ${shortTime(result.reminder.dueAt)}: ${result.reminder.text}`);
  },
);

const listReminders = defineTool(
  {
    name: 'list_reminders',
    description:
      'List the reminders that have not fired yet, soonest first, with their local times. Call this only when the person asks about their reminders, never on your own initiative.',
    input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  },
  () => ({}),
  (_input, { reminders }) => {
    const pending = reminders.list();
    return ok({ reminders: pending.map(asSeen) }, 'Checked your reminders');
  },
);

/** Places her `open_world` tool may open, and how the chat names them. */
const PLACES = {
  world: { route: '/muse', label: 'your twin’s world' },
  me: { route: '/', label: 'your profile' },
  diary: { route: '/diary', label: 'your diary' },
  dreams: { route: '/dreams', label: 'your dreams' },
  inbox: { route: '/inbox', label: 'your inbox' },
} as const satisfies Record<string, { readonly route: WorldRoute; readonly label: string }>;
type Place = keyof typeof PLACES;
const isPlace = (v: unknown): v is Place => typeof v === 'string' && Object.hasOwn(PLACES, v);

const openWorld = defineTool(
  {
    name: 'open_world',
    description:
      "Open ORCA's main window on one of its pages. Call this when the person asks to see something there. " +
      'world: the 3D room where they can see you, your outfits and the wardrobe. me: their profile. diary: their diary. dreams: their list of dreams and goals. inbox: notifications and reminders.',
    input_schema: {
      type: 'object',
      properties: { place: { type: 'string', enum: Object.keys(PLACES), description: 'Which page to open.' } },
      required: ['place'],
      additionalProperties: false,
    },
  },
  (r) => (isPlace(r['place']) ? { place: r['place'] } : null),
  ({ place }, deps) => {
    deps.openWorld(PLACES[place].route);
    return ok({ ok: true, opened: place }, `Opened ${PLACES[place].label}`);
  },
);

const addDream = defineTool(
  {
    name: 'add_dream',
    description:
      'Add a dream (a wish or a goal) to the Dreams page. Call this only when the person asks you to keep one, or says yes when you offer. Use their words, shortened if needed. At most 140 characters.',
    input_schema: {
      type: 'object',
      properties: { text: { type: 'string', description: 'The dream, such as "See the northern lights".' } },
      required: ['text'],
      additionalProperties: false,
    },
  },
  (r) => {
    const t = text(r['text']);
    return t === null ? null : { text: t };
  },
  (input, { dreams }) => {
    const result = dreams.add(input.text);
    if (!result.ok) return failed({ ok: false, error: 'empty', detail: 'The dream text was empty.' });
    return ok({ ok: true, dream: result.dream.text }, `Added to your dreams: ${result.dream.text}`);
  },
);

const DREAM_PROBLEMS = {
  'not-found': 'No open dream matches. `open` is how many open dreams they have; ask them which one they meant.',
  ambiguous: 'More than one open dream matches; `candidates` lists them. Ask which one.',
  'already-done': 'That dream is already marked as come true.',
} as const;

const completeDream = defineTool(
  {
    name: 'complete_dream',
    description:
      'Mark one of their dreams as come true. Call this when the person says they did it or that it happened. ' +
      'Name the dream by its text, or enough of it to pick out one. If several match, the result lists them so you can ask which one; if none matches, it says only how many are open, so ask them which dream they meant.',
    input_schema: {
      type: 'object',
      properties: { dream: { type: 'string', description: 'The dream as it reads on their list, or a distinctive part of it.' } },
      required: ['dream'],
      additionalProperties: false,
    },
  },
  (r) => {
    const t = text(r['dream']);
    return t === null ? null : { dream: t };
  },
  (input, { dreams }) => {
    const result = dreams.complete(input.dream);
    if (result.ok) return ok({ ok: true, completed: result.dream.text }, `Dream came true: ${result.dream.text}`);
    const named = result.error === 'not-found' ? { open: result.open } : { candidates: result.candidates };
    return failed({ ok: false, error: result.error, detail: DREAM_PROBLEMS[result.error], ...named });
  },
);

const MODE_PROBLEMS = {
  off: 'They have turned modes off in the privacy panel, so there is no mode to set. Tell them where to turn it back on if they want it.',
  paused: 'They paused context, so ORCA is not noting anything they tell it. Tell them it can be resumed from the privacy panel or the tray.',
} as const;

const setMode = defineTool(
  {
    name: 'set_mode',
    description:
      'Set the mode they are in: coding, studying, working or relaxing, or none to clear it. Call this when they tell you what they are doing now, such as "I\'m coding now" or "I\'m done working", ' +
      'in their words or spoken. The mode only tells you the context of what they say next; it is not a request to do anything else. Never set one from a guess.',
    input_schema: {
      type: 'object',
      properties: { mode: { type: 'string', enum: [...MODES, 'none'], description: 'The mode they named, or none when they are done.' } },
      required: ['mode'],
      additionalProperties: false,
    },
  },
  (r) => (r['mode'] === 'none' ? { mode: null } : MODES.find((m) => m === r['mode']) ? { mode: r['mode'] as Mode } : null),
  ({ mode }, { context }) => {
    const result = context.setMode(mode);
    if (!result.ok) return failed({ ok: false, error: result.error, detail: MODE_PROBLEMS[result.error] });
    return ok({ ok: true, mode: result.state.mode ?? 'none' }, result.state.mode ? `Mode: ${MODE_LABELS[result.state.mode]}` : 'Mode cleared');
  },
);

const startFocus = defineTool(
  {
    name: 'start_focus',
    description:
      'Start a focus session: a timer ORCA keeps for them, which replaces one already running. Call this only when they ask for one, or say yes when you offer, never on your own. ' +
      `Give the length in minutes, a whole number from ${FOCUS_MINUTES.min} to ${FOCUS_MINUTES.max}, or null when they want it to run until they stop it. ` +
      'ORCA tells them when the time is up, and may check in if it runs long. It never watches what they do.',
    input_schema: {
      type: 'object',
      properties: {
        minutes: { anyOf: [{ type: 'integer' }, { type: 'null' }], description: `Whole minutes, ${FOCUS_MINUTES.min} to ${FOCUS_MINUTES.max}, or null for until they stop.` },
      },
      required: ['minutes'],
      additionalProperties: false,
    },
  },
  (r) => parseFocusInput(r['minutes']),
  ({ minutes }, { focus }) => {
    focus.start(minutes);
    return ok({ ok: true, started: true, minutes }, minutes === null ? 'Focus until you stop' : `Focus: ${minutes} minutes`);
  },
);

const endFocus = defineTool(
  {
    name: 'end_focus',
    description: 'End the focus session that is running. Call this when they say they are done focusing or ask you to stop the timer. If none is running, it does nothing.',
    input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  },
  () => ({}),
  (_input, { focus }) => {
    const { ended } = focus.end();
    return ok({ ok: true, ended }, ended ? 'Focus ended' : null);
  },
);

const remember = defineTool(
  {
    name: 'remember',
    description:
      'Save one short thing about them that is worth keeping across chats: a lasting fact or a preference, or a mood guess they confirmed. ' +
      'Call this when they ask you to remember something, or share something plainly meant to be kept. They see every save in the chat and can undo it. ' +
      `Write it as one plain line, at most ${MEMORY_TEXT_MAX} characters, such as "Likes oat milk in coffee". Never save health or medical details, passwords, keys or other secrets; the tool refuses them.`,
    input_schema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'What to remember, as one short line.' },
        kind: { type: 'string', enum: [...MEMORY_KINDS], description: 'fact: something true about them. preference: something they like or want. mood: a guess about how they feel that they confirmed.' },
      },
      required: ['text', 'kind'],
      additionalProperties: false,
    },
  },
  (r) => {
    const t = text(r['text']);
    return t === null || !isMemoryKind(r['kind']) ? null : { text: t, kind: r['kind'] as MemoryKind };
  },
  (input, { memory }) => {
    const result = memory.remember(input.text, input.kind);
    if (!result.ok) return failed({ ok: false, error: result.error, detail: MEMORY_PROBLEMS[result.error] });
    return { content: { ok: true, id: result.memory.id }, isError: false, note: `Remembered: ${result.memory.text}`, memoryId: result.memory.id };
  },
);

const forget = defineTool(
  {
    name: 'forget',
    description: 'Delete one saved memory. Call this when they ask you to forget something you saved. Use its id from the list of saved memories in the latest context note that listed them.',
    input_schema: {
      type: 'object',
      properties: { id: { type: 'integer', description: 'The id of the memory, from the context note.' } },
      required: ['id'],
      additionalProperties: false,
    },
  },
  (r) => {
    const id = integer(r['id']);
    return id === null ? null : { id };
  },
  (input, { memory }) => {
    const result = memory.forget(input.id);
    if (!result.ok) return failed({ ok: false, error: result.error, detail: MEMORY_PROBLEMS[result.error] });
    // By id only: the turn is stored, and repeating the text here would keep a new copy of what she was asked to forget.
    return { ...ok({ ok: true }, `Forgot memory ${input.id}`), closesConversation: true };
  },
);

const TRY_PROBLEMS = {
  'not-found': 'No piece in the wardrobe has that name. `items` lists every piece you could put on; offer a few, or ask which one they meant.',
  ambiguous: 'More than one piece matches; `candidates` lists them. Ask which one.',
  locked: 'That piece is still locked. `milestone` is the milestone that opens it. Tell them, and offer something else.',
} as const;

const tryItem = defineTool(
  {
    name: 'try_item',
    description:
      'Put one piece of clothing from your wardrobe on you, so they see it in the world and on your companion. Call this when the person asks you to try something on or wear it, or says yes when you offer. ' +
      'Name the piece as it is called in the wardrobe, or enough of it to pick out one. If none matches, the result lists every piece you could pick; if several match, it lists them, so ask which one. ' +
      'There is no separate trying on: the piece is worn at once, in its first colour, and replaces what clashes with it (a top replaces a dress). The result says what you now wear. They can take it back with Undo in the wardrobe.',
    input_schema: {
      type: 'object',
      properties: { item: { type: 'string', description: 'The piece as it is named in the wardrobe, such as "Mini handbag", or a distinctive part of its name.' } },
      required: ['item'],
      additionalProperties: false,
    },
  },
  (r) => {
    const t = text(r['item']);
    return t === null ? null : { item: t };
  },
  (input, { wardrobe }) => {
    const result = wardrobe.tryItem(input.item);
    if (result.ok) {
      const content = { ok: true, item: result.item, changed: result.changed, wearing: result.wearing, ...(result.changed ? {} : { detail: 'You were already wearing it, so nothing changed.' }) };
      return ok(content, result.changed ? `Put on ${result.item}` : null);
    }
    const named = result.error === 'not-found' ? { items: result.items } : result.error === 'ambiguous' ? { candidates: result.candidates } : { item: result.item, milestone: result.milestone };
    return failed({ ok: false, error: result.error, detail: TRY_PROBLEMS[result.error], ...named });
  },
);

const WEAR_PROBLEMS = {
  'not-found': 'No saved outfit has that name. `outfits` lists their saved outfits (it may be empty); offer a few, or ask which one they meant.',
  ambiguous: 'More than one saved outfit matches; `candidates` lists them. Ask which one.',
} as const;

const wearSavedOutfit = defineTool(
  {
    name: 'wear_saved_outfit',
    description:
      'Wear one of the outfits they saved in the wardrobe, so they see it in the world and on your companion. Call this when the person asks you to wear a saved outfit by name, or says yes when you offer. ' +
      'Name the outfit as they saved it, or enough of it to pick out one. If none matches, the result lists their saved outfits; if several match, it lists them, so ask which one. ' +
      'It replaces everything you wear now, and the result says what you now wear. They can take it back with Undo in the wardrobe.',
    input_schema: {
      type: 'object',
      properties: { outfit: { type: 'string', description: 'The saved outfit as it is named in the wardrobe, or a distinctive part of its name.' } },
      required: ['outfit'],
      additionalProperties: false,
    },
  },
  (r) => {
    const t = text(r['outfit']);
    return t === null ? null : { outfit: t };
  },
  (input, { wardrobe }) => {
    const result = wardrobe.wearSaved(input.outfit);
    if (result.ok) {
      const content = { ok: true, outfit: result.outfit, changed: result.changed, wearing: result.wearing, ...(result.changed ? {} : { detail: 'You were already wearing it, so nothing changed.' }) };
      return ok(content, result.changed ? `Wearing your ${result.outfit} outfit` : null);
    }
    const named = result.error === 'not-found' ? { outfits: result.outfits } : { candidates: result.candidates };
    return failed({ ok: false, error: result.error, detail: WEAR_PROBLEMS[result.error], ...named });
  },
);

/**
 * Every tool she has, in a fixed order. The whole set is declared from a conversation's first
 * request: adding or reordering one would change the prefix that preserved thinking and the prompt
 * cache depend on, which starts a new conversation (the prefix hash changes).
 */
const TOOLS: readonly Tool[] = [addReminder, listReminders, openWorld, addDream, completeDream, setMode, remember, forget, startFocus, endFocus, tryItem, wearSavedOutfit];

export const TOOL_DEFINITIONS: readonly Anthropic.Beta.BetaTool[] = TOOLS.map((t) => t.definition);

const byName = new Map(TOOLS.map((t) => [t.definition.name, t]));

export function runTool(
  block: Pick<Anthropic.Beta.BetaToolUseBlock, 'id' | 'name' | 'input'>,
  deps: ToolDeps,
): Omit<ToolOutcome, 'content' | 'isError'> & { readonly result: Anthropic.Beta.BetaToolResultBlockParam } {
  const answer = (content: unknown, isError: boolean) => ({ type: 'tool_result' as const, tool_use_id: block.id, content: JSON.stringify(content), ...(isError ? { is_error: true } : {}) });
  const tool = byName.get(block.name);
  if (!tool) return { result: answer({ error: 'unknown-tool', name: block.name }, true), note: null };
  let outcome: ToolOutcome | null;
  try {
    outcome = tool.execute(block.input, deps);
  } catch (error) {
    console.error(`[orca] the ${block.name} tool failed`, error);
    return { result: answer({ ok: false, error: 'failed', detail: 'ORCA could not do that just now.' }, true), note: null };
  }
  // Not run: the input does not match the schema. Answered as the docs say for unparseable input, so the model can retry.
  if (outcome === null) return { result: answer({ INVALID_JSON: JSON.stringify(block.input) }, true), note: null };
  const { content, isError, ...rest } = outcome;
  return { result: answer(content, isError), ...rest };
}
