# 0005. The conversation engine

Status: accepted

Amended by [ADR 0013](0013-openrouter-provider.md): the person may choose OpenRouter's free models instead of Claude. Wherever this record says something goes to Claude, it then goes to OpenRouter and to the company that runs the chosen model, which may log it or train on it as that company and the person's OpenRouter privacy settings allow.

## Context

Phase 5a gives her a voice in text: a chat in the companion, answered by Claude (Claude Opus 5.5, `claude-opus-5-5`, by default), with a few tools that act on ORCA's own data. Decisions 1 and 2 of the plan fix the shape: conversation text goes to Claude, the loop runs locally in the Electron main process, and history stays in local SQLite. The API credential must never reach a page.

Claude Opus 5.5 brings constraints the engine is built around:

- Thinking is always on. `thinking: {type: "disabled"}` and budgets are 400s; effort is the lever.
- **Preserved thinking.** A thinking block's signature binds it to the conversation before it: the `system` prompt, the `tools` array and every earlier message. Replaying an edited history either fails with a 400 or drops the block, depending on the account and on `thinking.block_binding.prefix_mismatch_behavior`.
- Forced `tool_choice` is a 400. Strict tools with `tool_choice: auto` are the way to steer.
- Prompt caching works on the same bytes: anything that changes the prefix makes every later request pay for it again.

## Decision

### The loop: local, streamed, append-only

- `desktop/src/assistant/engine.ts` is Electron-free. It takes the SQLite table, a `Provider`, the tools and an `emit` function, so the unit tests drive it with a scripted provider and a real in-memory database.
- **Append-only history.** Every request is the stored conversation, byte for byte as first sent, plus this turn's messages. Messages are stored as the JSON string the request carried and replayed by parsing that string, so `JSON.stringify` gives the same bytes on every later request. Nothing is ever edited or removed from a live conversation.
- **Per-turn context** (local time with its UTC offset and time zone, her name, the person's name from the Me page) goes in a `role: "system"` message appended after each user message. The mode joins it in Phase 7a. Earlier notes stay as they were.
- **A turn** is one user message, its context note, and one or more rounds: stream a reply, run its tools, append the results, repeat. It is stored in one transaction when it ends, with its stats. A turn that produced nothing of hers (an error before any reply, a refusal of the first reply, a stop before any text) is not kept: the message goes back to the input and only the stats row is written.
- **Stop reasons.** `end_turn` stores the reply. `tool_use` stores it and runs the tools. `pause_turn` stores it and sends again. `max_tokens` keeps a text reply (shown as cut short) and never runs a tool call cut off mid-input. `refusal` discards that reply. `model_context_window_exceeded` keeps text and says the chat is full. Branching is on `stop_reason`, never on `stop_details`.
- **Stop** aborts the stream through an `AbortController`. Text already shown is kept as a text-only assistant message; a reply whose tools had not run yet is dropped with them, so no `tool_use` is ever stored without its `tool_result`.
- **Guard.** At most 8 requests per turn (`MAX_ROUNDS`), so a model that keeps retrying a tool cannot loop forever.
- **A turn always settles.** If the stored conversation cannot be read as a turn ends, the settled event carries no view: the page keeps what it shows, a finished turn counts as failed, and the message goes back to the input. The turn's promise ends in a logged catch, so it never rejects unhandled.

**Rejected:** Managed Agents (hosts the loop and keeps history in Anthropic's cloud, against decision 2); the SDK's tool runner (it would own the message list, and the engine needs to own every byte for preserved thinking and storage); keeping history only in memory and storing at quit (a crash would lose the chat).

### The request

`desktop/src/assistant/claude.ts` builds it, as a pure function the tests check:

- `client.beta.messages.stream(...)`, then `finalMessage()`. The beta namespace is needed for `fallbacks` and `block_binding`.
- `thinking: {type: "adaptive", block_binding: {prefix_mismatch_behavior: "drop_block"}}`, `output_config: {effort: "low"}`, `max_tokens: 16000` (room for low-effort thinking plus a chat-sized reply; a ceiling, not a target).
- `fallbacks: "default"` with beta `server-side-fallback-2026-07-01`. After a mid-output fallback, the reply is stored in its echo form: thinking, tool calls and other model-internal blocks before the final `fallback` block are left out, text is kept, and `fallback` blocks stay where they appeared.
- No `tool_choice` (auto). Every tool is `strict: true` with `eager_input_streaming: true`.
- Errors: the SDK retries connection errors, 429 and 5xx itself. The provider retries, at most twice in a row, only stream failures that are not API errors (unparseable tool input, a dropped connection mid-stream) and rethrows API errors, sorted by their `type` into the chat's problems (mid-stream errors carry a type but no status). A 400 (`invalid_request_error`) is the `rejected` problem: the same request would fail again, so the chat says sending it again will not help and points to chat settings. Logs carry the error class, status, type, code and request id, never a body.

**`prefix_mismatch_behavior`.** Set on every request, because leaving it unset gives a 400 on some accounts and silent outdated thinking on others. The app sends `drop_block`: if the history ever differs from what a block was made under, that block's reasoning is lost but the reply still comes, and every drop is logged from `input_transformations`. The smoke script sends `error`, so any edit fails it. Prefix stability is also tested directly (below), so the setting is a safety net, not the mechanism.

### Models

Chat offers three models, `CHAT_MODELS` in the contract: `claude-opus-5-5` (the default), `claude-sonnet-5-5` and `claude-fable-5-2`. Each takes everything the request sends: adaptive thinking with `block_binding`, `output_config.effort`, `fallbacks: "default"`, and mid-conversation `role: "system"` messages. The list was checked against the claude-api skill's model tables, not by real requests. Main refuses any other id, and a stored id no longer offered falls back to the default. Fable 5.2 needs 30-day data retention, and in an organization with customer-managed encryption keys it refuses strict tools; both come back as a 400, which the chat words as `rejected`.

**Rejected:** any id of the right shape (a real model such as `claude-haiku-4-5` refuses `output_config.effort`, so every turn failed); Claude Haiku 5.5 (no server-side fallback, so a refused message stays refused); Claude Sonnet 5 (no mid-conversation system messages); Claude Opus 5 and Fable 5.1 (they take the request, but cost more than the models that replaced them).

### Prefix identity and caching

- **Frozen prefix.** The system prompt is the persona (`desktop/assistant/persona.md`, bundled into main with `?raw`), one text block with `cache_control: {type: "ephemeral"}`. The five tools follow in a fixed order and never change during a conversation. Their SHA-256 (16 hex characters) is the prefix hash.
- **Tail.** Top-level `cache_control: {type: "ephemeral"}` caches the growing conversation, so each turn reads the previous turn's prefix. Two of the four breakpoint slots are used. Both use the default 5-minute TTL; a chat that pauses longer pays one cache write on its next turn, which is cheaper than the 1-hour TTL's doubled write price at chat volumes (inferred, not measured).
- **A conversation is bound** to its persona version, prefix hash and model. If any differs (a new persona version, a tool edit, a model change in settings), the next message starts a new conversation instead of replaying thinking blocks under a different prefix or model.
- The cache is verified two ways. Unit tests check the request shape: the breakpoint sits on the system block only, the top-level field is set, and each request begins with the previous one byte for byte. `npm run assistant:smoke` prints real `cache_read_input_tokens` for two turns (written, not run: it bills).

### New conversations and retention

- **Idle gap: 6 hours.** After 6 hours without a message the next one starts a new conversation. The cache (5 minutes) is long cold by then, a new session is usually a new topic, and it bounds how much history each request carries, since 5a has no compaction. Shorter gaps split one evening's chat; longer ones grow requests without a benefit.
- **New chat** inserts an empty conversation (unless the current one is already empty), so the choice survives a restart.
- **Retention** deletes whole conversations whose last turn is older than the setting (1, 7, 30, 90 or 365 days; default 30), at startup, every hour while ORCA runs, when the computer wakes from sleep, before each new conversation, and when the setting changes. The hourly timer lives in main's wiring (`assistant.ts`), not in the Electron-free engine, and stops at quit; a failed delete is logged and the next check tries again. The idle gap is shorter than the shortest retention, checked at module load, so the live conversation is never touched. **Delete all** stops a running turn, then deletes every conversation; both deletes checkpoint the WAL, and `secure_delete` is on, so deleted text does not linger in the file.

### Storage

Schema 3 (append-only migration) adds `conversations (id, started_at, last_at, persona_version, prefix_hash, model)`, `turns (conversation_id, started_at, first_text_ms, total_ms, requests, input/cache-read/cache-write/output tokens, outcome)` and `messages (conversation_id, turn_id, role, content, display, usage, created_at)`. `content` is the API JSON; `display` holds the lines the chat shows for it (their message, her reply, a line per tool action), so the chat never re-derives text from API blocks. Deletes cascade.

### Tools

`desktop/src/assistant/tools.ts`, in this order: `add_reminder`, `list_reminders`, `open_world`, `add_dream`, `complete_dream`. Every input is parsed by hand before a tool runs: exactly the schema's keys, the right types, and the enum for `open_world`. Input that does not match is answered `{"INVALID_JSON": ...}` with `is_error`, and nothing runs. Reminders go through the 4c scheduler's `add`, so the model meets the inbox form's rules (text length, past, a year ahead, 100 pending); a time must be RFC 3339 with an offset. Dreams are edited in the Dreams store's persisted value with the store's own parser (`src/modules/dreams/model.ts`), written through the hub so every window's store follows; completing one raises `task.completed`, so she celebrates and history records it. No wardrobe, focus or memory tools yet. Later decisions added `set_mode`, `remember` and `forget` ([ADR 0008](0008-context-and-memory.md)), `start_focus` and `end_focus` ([ADR 0009](0009-focus-and-check-ins.md)), and `try_item` and `wear_saved_outfit` ([ADR 0012](0012-wardrobe-tools.md)), twelve in all.

What a tool reads goes to Claude as its result. `list_reminders` is described to her, and in the persona, as a tool to call only when the person asks about their reminders, never on her own initiative. `complete_dream` matches whole words of a dream's text, in order, and never a dream whose text sits inside the query ("Go" does not match "Go to Japan"). When several open dreams match, the result lists their text so she can ask which; when none matches, it gives only how many are open.

### Credentials

`desktop/src/assistant/credentials.ts`, main only:

1. `ANTHROPIC_API_KEY` or `ANTHROPIC_AUTH_TOKEN` in the environment: the zero-argument `new Anthropic()`.
2. A key pasted in chat settings: sent once over IPC, checked for the `sk-ant-` shape, encrypted with Electron's `safeStorage` and stored base64 in the `shell.assistant.key` row (pages can never read `shell.*`).
3. An `ant auth login` profile, found with the SDK's own `loadConfig()` (files only, no network): the zero-argument client.
4. None: the chat shows how to set it up, and nothing is sent.

The saved key comes before the profile: it was put in ORCA for ORCA, and a sign-in that has expired would otherwise hide the key pasted to replace it. Chat settings state the order.

If `safeStorage` has no real keyring (`basic_text` or `unknown` on Linux, or encryption unavailable), ORCA refuses to store a key and says why: `basic_text` is obfuscation with a fixed password, as good as plain text. Pages only ever learn where access comes from and whether a key is saved. A unit test runs the whole service with a made-up key and checks that it appears in no answer to a page, no chat event and no log line; the e2e checks it appears in no file of the profile.

### The chat in the companion

A chat button grows the companion window from 220x340 to 380x600, up and to the left from her bottom-right corner, kept whole on its display. Collapsing returns her to exactly where she was. Her remembered position stays the compact one: while expanded, a drag saves the compact window that the expanded one stands for. Only her own page may resize her. The expanded view shows her portrait, the conversation with streamed replies and action lines, Stop, New chat, chat settings, and a line naming what goes to Claude: "Sent to Anthropic’s Claude: your messages, the local time, her name and yours, and any reminders or dreams she reads or changes for you. Nothing else goes to Claude. History stays on this computer." Opening it puts the cursor in the message box. She takes her thinking pose from the turn's events. Problems get one in-character line and one plain explanation.

**Events and the view.** Main numbers every chat event and keeps the running turn with the same reducer the page uses (`advanceTurn` in `src/companion/chat/model.ts`). A window that opens mid-turn asks for the view: the stored conversation, the turn so far, and the number of the last event it holds. Events that arrive before the view wait for it, and those it already holds are skipped, so the order the two arrive in does not matter. She is busy exactly while there is a turn.

## Consequences

- Main's bundle includes the SDK: 1.47 MB, against 98 KB for the same main with the SDK left out (measured). It now resolves packages to their Node builds; with Vite's browser defaults the SDK's Node built-ins were stubs that throw.
- Idle memory, measured with `npm run desktop:ram` while this machine had under 1.4 GiB available and a full swap, so the totals swing by about 100 MiB within one run: the compact companion's median was 394, 306 and 343 MiB over three runs, the expanded one 465, 416, 305 and 422 MiB over four. Her renderer alone was 151 to 168 MiB compact and 151 to 178 MiB expanded. The chat view costs a little renderer memory (about 15 MiB at the median, inferred from those ranges); the totals cannot separate it from the noise. The Phase 4 figure (444 MiB, 401 settled) was taken under less pressure and is not comparable.
- `@anthropic-ai/sdk` 1.20.0 is pinned exactly. Its licence is Apache-2.0 (the plan said MIT); it pulls in `standardwebhooks` (MIT), `json-schema-to-ts` (MIT) and `@opentelemetry/api` (Apache-2.0).
- Every e2e launch now drops `ANTHROPIC_*` from the environment and passes `--password-store=basic`, so no test can reach Anthropic or open the real keyring. The e2e and RAM runs set `ORCA_E2E_ASSISTANT=scripted`, which makes her answer from a script in main.
