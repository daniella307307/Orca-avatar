# 0013. OpenRouter as a second chat provider

Status: accepted. Built and tested against a local fake of OpenRouter; no request has reached the real host.

## Context

The person asked to chat with her through OpenRouter's free models instead of paying for Claude. Her chat runs in main ([ADR 0005](0005-conversation-engine.md)): the engine sends an Anthropic-shaped request (frozen system blocks, tools, the stored conversation with its per-turn context notes) to a `Provider` and stores the Anthropic-shaped reply. `claude.ts` is the only real provider. The Claude key lives in the OS keyring, under a `shell.*` key that pages cannot read, and never reaches a renderer.

OpenRouter speaks the OpenAI chat format: system, user, assistant and `tool` messages, `tool_calls` with JSON-string arguments, and SSE streaming with keep-alive comment lines. Its free models allow 50 requests a day, or 1000 a day once the account has bought at least 10 credits. Each free model runs at some provider company, and whether that company may log or train on a request depends on the account's privacy settings at openrouter.ai/settings/privacy.

## Decision

**What is stored.** Three `shell.*` rows in `kv`, so pages never read them:

| Key | Value | Absent means |
|---|---|---|
| `shell.assistant.provider` | `openrouter` | Claude, the default |
| `shell.assistant.openrouter.model` | the id the person picked, such as `vendor/model:free` | no model picked yet |
| `shell.assistant.openrouter.key` | the key encrypted by the OS keyring, base64 | no key saved |

The Claude model stays in `shell.assistant.model`, so switching back to Claude finds the model the person had. ORCA hard-codes no OpenRouter model: until the person picks one, a message gets the `no-model` problem, whose line says to pick one in chat settings.

```ts
// src/platform/contract.ts
export const CHAT_PROVIDERS = ['claude', 'openrouter'] as const;
export type ChatProvider = (typeof CHAT_PROVIDERS)[number];
export interface OpenRouterModel { readonly id: string; readonly name: string }
export interface AssistantStatus {
  // ...the Claude fields as before
  readonly provider: ChatProvider;
  readonly openRouter: { readonly keySaved: boolean; readonly model: string | null };
}
export type OpenRouterModelsResult =
  | { readonly ok: true; readonly models: readonly OpenRouterModel[] }
  | { readonly ok: false; readonly problem: 'offline' | 'unavailable' | 'failed' };
```

**One way to keep a key.** `savedSecret(kv, keyring, key)` in `credentials.ts` encrypts, decrypts, reports and removes one keyring-encrypted row. The Claude credentials and the OpenRouter key both use it. The OpenRouter key is saved only with a real keyring, is never logged, and leaves main only in the `Authorization` header of a request to OpenRouter. Pages learn only whether one is saved.

**Which model a conversation is bound to.** A conversation already keeps the model it started on, and a different model starts a new one. The engine's model string is the Claude id as before, or `openrouter:<id>`. Changing the provider therefore starts a new conversation, exactly as a model change does, and a Claude history is never sent to OpenRouter or the reverse.

**Switching while she answers.** Changing the provider, the OpenRouter model or the Claude model while a reply runs stops that reply first, waits for it to settle, and only then starts the chat shown over. What she had said by then is kept with the conversation it belongs to, as with Stop, and shows again on a switch back; a message she had not begun to answer goes back to the input, ready to send to the new model. Before this, the reply ran on and was saved to the old conversation while the window already showed the new one, so it vanished. The person most often switches mid-reply because the model is slow or stuck, so the switch itself is the Stop they want.

**The provider.** `desktop/src/assistant/openrouter.ts` implements `Provider` with the built-in `fetch`, adding no dependency. Stored history keeps the Anthropic shape: the provider translates each request out and each reply back.

- The system blocks become one leading `system` message. Each per-turn context note becomes a `system` message in its place.
- Text blocks become message text. `tool_use` becomes the assistant message's `tool_calls`, and each `tool_result` becomes a `role: "tool"` message right after it. Thinking and fallback blocks are dropped.
- Tool definitions become `{type: "function", function: {name, description, parameters}}`, sent on every request.
- The stream is read line by line: comment lines (keep-alives) are skipped, text deltas are joined, tool-call chunks are joined by `index`, and `[DONE]` ends it. A chunk with a top-level `error` ends the turn with that error.
- `tool_calls` maps to the `tool_use` stop reason, `stop` to `end_turn`, `length` to `max_tokens`, and `content_filter` to `refusal`. Calls that arrive with `stop` still count as `tool_use`, so no call is stored without its result.
- Arguments that are not valid JSON are stored as the raw string. No tool accepts a string, so the call gets the same `INVALID_JSON` result as any input that fails its schema, and the next request sends the same string back.
- Headers: `Authorization`, `Content-Type` and `X-OpenRouter-Title: ORCA`. No `HTTP-Referer`, no `user` field, nothing that identifies the person.

**A model that stalls.** Free models are slow and sometimes stop mid-reply, and OpenRouter keeps a quiet stream alive with keep-alive comments, so Stop alone would be the only way out. Two limits end such a request with `unavailable`, whose line says to try again or pick another free model:

- **45 s for the first byte**, that is for the response headers. OpenRouter sends keep-alives while the model starts, so its headers come before the model's first word, and 45 s with no answer at all is a dead connection or a stuck host, not a slow model. That order is inferred from what keep-alives are for; the API notes do not state it.
- **90 s between two `data:` lines.** Only data lines count, whatever they hold (text, tool-call parts, usage); keep-alives do not. A free model queued at a busy provider can take tens of seconds to start, so the limit sits well past that, and still ends a stall before she has sat silent for minutes. A model streaming slowly but steadily is never cut off, however long the whole reply takes.

Stop still ends a request at once and counts as `stopped`. The constants are `FIRST_BYTE_MS` and `IDLE_MS` in `openrouter.ts`, tested with fake timers.

Errors map onto the existing problems: 401 and 403 are `auth`, 402 and 429 are `rate-limit` (worded for OpenRouter as the free limit), 400 is `rejected`, 404 is `model`, 5xx is `unavailable`, a failed connection is `offline`, and an abort is `stopped`. The chat words each problem for the provider in use, from one table per provider.

**Picking a model.** Main fetches `GET /api/v1/models?supported_parameters=tools` when the person opens the picker or presses Refresh, and for the hourly check below, never at startup, and always with no key. It keeps only free models: an id ending in `:free`, or a price of `"0"` for both prompt and completion (routers, priced `"-1"`, are not free). Main remembers the last list and accepts a model only from it, so a page cannot pick a paid model. The chosen id is kept, and shown, even after it leaves the list.

**Still free at every turn.** A price can be set on a model after the person picked it. A `:free` id is free by name, so it needs no check and costs no request. Any other id is checked before each request of a turn against the remembered list. When that list is an hour old or more, or missing after a restart, main fetches it again first, still without the key. A model no longer in it gets the `not-free` problem: nothing is sent, the message goes back, and the line says to pick a free model. A list that cannot be fetched refuses the turn with the list's own problem (`offline`, `unavailable` or `failed`) rather than risk a paid request. The cost is at most one list request an hour, only for a model without `:free`. A list request on every message would double the requests for a check that changes rarely, and checking only when the picker opens would never catch a price set while the person keeps chatting.

**Network.** Main's `fetch` is Node's and no CSP applies to it; main restricts no hosts, so nothing is opened up. The CSP of `app://orca` pages is unchanged: renderers never call OpenRouter. `ORCA_E2E_OPENROUTER_URL` replaces the base URL, so the e2e talks to a local fake and never to the real host. `ORCA_E2E_KEYRING=ephemeral` gives the e2e a keyring whose key lives only in that process's memory, since the e2e runs with `--password-store=basic` and has no real one.

**What the person is told.** Next to the switch, before it is turned on: what is sent goes to OpenRouter and to the company that runs the chosen free model; whether it may be logged or used for training depends on that company and on the OpenRouter privacy settings at openrouter.ai/settings/privacy; free models have daily limits. The in-app notice under the chat names whichever provider is in use. The privacy page, the voice page, the README and the ADRs say Claude or OpenRouter, whichever the person chose.

**Rejected:**

- One `shell.assistant.chat` row holding `{provider, model}`: switching to OpenRouter and back would lose the Claude model.
- A generic `saveKey(provider, key)` and `setModel(provider, model)`: with two providers it migrates every caller for no gain in what the person can do.
- A default free model: the free list changes, and a hard-coded id would break silently.
- Fetching the model list at startup: a request to OpenRouter the person did not ask for.
- An OpenAI SDK: a new dependency for one endpoint.
- Refusing a switch while a reply runs: the person would have to go back, press Stop and return, just when the model is stuck.
- Fetching the free list before every message: it doubles the requests for a check whose answer changes rarely.

## Consequences

- Her tools are the same tools; only the wire format changes. Whether a given free model calls them well is up to that model, and is untested.
- Free models vary in context length and in how they treat mid-conversation system messages. A model that rejects them gets `rejected`, and the person can pick another.
- Usage is stored from the final chunk's `usage` when OpenRouter sends one; cache columns stay 0.
- The real OpenRouter host is untested by design: every test, unit and e2e, runs against fakes.
