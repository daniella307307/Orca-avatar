import { useEffect, useState } from 'react';
import {
  CHAT_MODELS,
  RETENTION_DAYS,
  type AssistantLink,
  type AssistantStatus,
  type ChatLink,
  type ChatModel,
  type ChatProvider,
  type CredentialSource,
  type OpenRouterModel,
  type OpenRouterModelsResult,
  type RetentionDays,
  type SaveKeyError,
} from '../../platform/contract';
import s from './Chat.module.css';

const SOURCES: Readonly<Record<CredentialSource, string>> = {
  environment: 'Using the API key from the environment (ANTHROPIC_API_KEY).',
  profile: 'Using your Anthropic sign-in from `ant auth login`.',
  'saved-key': 'Using the API key saved on this computer.',
  none: 'Not set up yet. Set ANTHROPIC_API_KEY, paste an API key below, or sign in with `ant auth login`.',
  scripted: 'Test mode: replies come from a script, and nothing is sent to Anthropic.',
};

const ORDER = 'ORCA uses the first it finds: ANTHROPIC_API_KEY, then a key saved here, then your `ant auth login` sign-in.';

const NO_KEYRING = 'This computer has no keyring ORCA can encrypt a key with, so ORCA will not store one. Use ANTHROPIC_API_KEY or `ant auth login` instead.';

const KEY_ERRORS: Readonly<Record<SaveKeyError, string>> = {
  'bad-key': 'That does not look like an Anthropic API key (they start with sk-ant-).',
  'no-keyring': NO_KEYRING,
};

/** Prices per token against the default's: Sonnet 5.5 costs half of Opus 5.5, Fable 5.2 twice. */
const MODEL_NAMES: Readonly<Record<ChatModel, string>> = {
  'claude-opus-5-5': 'Claude Opus 5.5 (default)',
  'claude-sonnet-5-5': 'Claude Sonnet 5.5, half the price',
  'claude-fable-5-2': 'Claude Fable 5.2, the most capable, twice the price',
};

/** Shown beside the switch, before the person turns it on. */
export const OPENROUTER_PRIVACY =
  'Free models through OpenRouter, instead of Claude. Everything the note under the chat lists then goes to OpenRouter and to the company that runs the free model you pick, not to Anthropic. Whether they may log it or train on it depends on that company and on your OpenRouter privacy settings (openrouter.ai/settings/privacy); some free models work only if those settings allow it. Free models have daily limits: 50 requests a day, or 1000 a day once your OpenRouter account has bought at least 10 credits.';

const OPENROUTER_KEY_ERRORS: Readonly<Record<SaveKeyError, string>> = {
  'bad-key': 'That does not look like an OpenRouter API key.',
  'no-keyring': 'This computer has no keyring ORCA can encrypt a key with, so ORCA will not store an OpenRouter key.',
};

const LIST_PROBLEMS: Readonly<Record<Extract<OpenRouterModelsResult, { ok: false }>['problem'], string>> = {
  offline: 'ORCA could not reach OpenRouter for its list. Check the internet connection and press Refresh.',
  unavailable: 'OpenRouter is unavailable right now. Press Refresh to try again.',
  failed: 'OpenRouter’s list could not be read. Press Refresh to try again.',
};

type Listing = { readonly state: 'closed' | 'loading' } | { readonly state: 'shown'; readonly models: readonly OpenRouterModel[] } | { readonly state: 'failed'; readonly problem: string };

/** OpenRouter's key and free model. This page asks for the list only when the person opens the picker or presses Refresh. */
function OpenRouterSettings({ assistant, status, setStatus, setNote }: { assistant: AssistantLink; status: AssistantStatus; setStatus: (s: AssistantStatus) => void; setNote: (n: string) => void }) {
  const [key, setKey] = useState('');
  const [listing, setListing] = useState<Listing>({ state: 'closed' });
  const { keySaved, model } = status.openRouter;
  const models = listing.state === 'shown' ? listing.models : [];
  const listed = models.find((m) => m.id === model);

  async function saveKey() {
    const pasted = key;
    setKey('');
    const result = await assistant.saveOpenRouterKey(pasted);
    if (result.ok) {
      setStatus(result.status);
      setNote('OpenRouter key saved.');
    } else setNote(OPENROUTER_KEY_ERRORS[result.error]);
  }

  async function list() {
    setListing({ state: 'loading' });
    const result = await assistant.openRouterModels();
    setListing(result.ok ? { state: 'shown', models: result.models } : { state: 'failed', problem: LIST_PROBLEMS[result.problem] });
  }

  async function pick(id: string) {
    const result = await assistant.setOpenRouterModel(id);
    if (result.ok) {
      setStatus(result.status);
      setNote('Model saved. Your next message starts a new chat with it.');
    } else setNote('ORCA can’t use that model. Press Refresh and pick again.');
  }

  return (
    <>
      <h3>OpenRouter access</h3>
      {keySaved ? (
        <div className={s.row}>
          <p>An OpenRouter key is saved, encrypted by your system keyring.</p>
          <button type="button" className={s.tool} onClick={() => void assistant.removeOpenRouterKey().then(setStatus)}>
            Remove OpenRouter key
          </button>
        </div>
      ) : (
        <form
          className={s.row}
          onSubmit={(event) => {
            event.preventDefault();
            void saveKey();
          }}
        >
          <label className={s.label}>
            OpenRouter API key
            <input className={s.field} type="password" autoComplete="off" spellCheck={false} value={key} onChange={(event) => setKey(event.target.value)} />
          </label>
          <button type="submit" className={s.tool} disabled={!key.trim()}>
            Save OpenRouter key
          </button>
        </form>
      )}
      {!status.keyring && !keySaved && <p className={s.plain}>{OPENROUTER_KEY_ERRORS['no-keyring']}</p>}

      <h3>Free model</h3>
      <p data-testid="openrouter-model">
        {model === null ? 'No model picked yet. Pick one to chat.' : `Chosen: ${listed?.name ?? model}${listing.state === 'shown' && !listed ? ' (no longer on OpenRouter’s free list)' : ''}`}
      </p>
      {listing.state === 'closed' ? (
        <button type="button" className={s.tool} onClick={() => void list()}>
          Choose a free model…
        </button>
      ) : (
        <>
          <div className={s.row}>
            {listing.state === 'shown' && (
              <label className={s.label}>
                Free model
                <select className={s.field} value={model ?? ''} onChange={(event) => void pick(event.target.value)}>
                  {model === null && (
                    <option value="" disabled>
                      Pick a model
                    </option>
                  )}
                  {model !== null && !listed && <option value={model}>{model} (no longer listed)</option>}
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button type="button" className={s.tool} disabled={listing.state === 'loading'} onClick={() => void list()}>
              Refresh
            </button>
          </div>
          {listing.state === 'loading' && <p className={s.plain}>Asking OpenRouter for its free models that can use her tools…</p>}
          {listing.state === 'failed' && <p className={s.plain}>{listing.problem}</p>}
          {listing.state === 'shown' && models.length === 0 && <p className={s.plain}>OpenRouter lists no free models that can use her tools right now.</p>}
          <p className={s.plain}>The list comes from OpenRouter. Asking for it sends no key and no messages.</p>
        </>
      )}
    </>
  );
}

const daysLabel = (days: RetentionDays) => (days === 1 ? '1 day' : days === 365 ? '1 year' : `${days} days`);

/** Chat settings. The key goes to main once; this page only ever learns whether one is saved. */
export function ChatSettings({
  assistant,
  chat,
  onDone,
  onOpenVoice,
  onOpenPrivacy,
}: {
  assistant: AssistantLink;
  chat: ChatLink;
  onDone: () => void;
  onOpenVoice?: () => void;
  onOpenPrivacy?: () => void;
}) {
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [key, setKey] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    void assistant.status().then(setStatus);
  }, [assistant]);

  async function saveKey() {
    const pasted = key;
    // Not kept in this page any longer than the call.
    setKey('');
    const result = await assistant.saveKey(pasted);
    if (result.ok) {
      setStatus(result.status);
      setNote('Saved.');
    } else {
      setNote(KEY_ERRORS[result.error]);
    }
  }

  async function choose(provider: ChatProvider) {
    setStatus(await assistant.setProvider(provider));
    setNote(provider === 'openrouter' ? 'OpenRouter chosen. Your next message starts a new chat.' : 'Claude chosen. Your next message starts a new chat.');
  }

  async function saveModel(next: ChatModel) {
    const result = await assistant.setModel(next);
    if (result.ok) {
      setStatus(result.status);
      setNote('Model saved. Your next message starts a new chat with it.');
    } else setNote('ORCA can’t use that model.');
  }

  if (!status) return <section className={s.settings} aria-label="Chat settings" />;

  return (
    <section className={s.settings} aria-label="Chat settings">
      <h2>Chat settings</h2>
      <h3>Who answers</h3>
      <div role="radiogroup" aria-label="Who answers">
        <label className={s.choice}>
          <input type="radio" name="provider" checked={status.provider === 'claude'} onChange={() => void choose('claude')} />
          Claude (default)
        </label>
        <p className={s.plain}>Anthropic’s Claude, billed to your Anthropic account.</p>
        <label className={s.choice}>
          <input type="radio" name="provider" checked={status.provider === 'openrouter'} onChange={() => void choose('openrouter')} />
          OpenRouter, free models
        </label>
        <p className={s.plain} data-testid="openrouter-privacy">
          {OPENROUTER_PRIVACY}
        </p>
      </div>

      {status.provider === 'openrouter' ? (
        <OpenRouterSettings assistant={assistant} status={status} setStatus={setStatus} setNote={setNote} />
      ) : (
        <>
          <h3>Claude access</h3>
          <p data-testid="credential-source">{SOURCES[status.credentials]}</p>
          {status.credentials !== 'scripted' && <p className={s.plain}>{ORDER}</p>}
          {status.keySaved ? (
            <div className={s.row}>
              <p>An API key is saved, encrypted by your system keyring.</p>
              <button type="button" className={s.tool} onClick={() => void assistant.removeKey().then(setStatus)}>
                Remove key
              </button>
            </div>
          ) : (
            <form
              className={s.row}
              onSubmit={(event) => {
                event.preventDefault();
                void saveKey();
              }}
            >
              <label className={s.label}>
                API key
                <input className={s.field} type="password" autoComplete="off" spellCheck={false} value={key} onChange={(event) => setKey(event.target.value)} />
              </label>
              <button type="submit" className={s.tool} disabled={!key.trim()}>
                Save key
              </button>
            </form>
          )}
          {!status.keyring && !status.keySaved && <p className={s.plain}>{NO_KEYRING}</p>}

          <h3>Model</h3>
          <label className={s.label}>
            Model
            <select
              className={s.field}
              value={status.model}
              onChange={(event) => {
                const next = CHAT_MODELS.find((id) => id === event.target.value);
                if (next) void saveModel(next);
              }}
            >
              {CHAT_MODELS.map((id) => (
                <option key={id} value={id}>
                  {MODEL_NAMES[id]}
                </option>
              ))}
            </select>
          </label>
        </>
      )}

      <h3>History</h3>
      <label className={s.label}>
        Keep conversations for
        <select className={s.field} value={status.retentionDays} onChange={(event) => void assistant.setRetention(Number(event.target.value) as RetentionDays).then(setStatus)}>
          {RETENTION_DAYS.map((days) => (
            <option key={days} value={days}>
              {daysLabel(days)}
            </option>
          ))}
        </select>
      </label>
      {confirming ? (
        <div className={s.row} role="group" aria-label="Confirm deleting">
          <p>Delete every conversation? This cannot be undone.</p>
          <button
            type="button"
            className={s.danger}
            onClick={() =>
              void chat.deleteAll().then(() => {
                setConfirming(false);
                setNote('All conversations deleted.');
              })
            }
          >
            Delete all
          </button>
          <button type="button" className={s.tool} onClick={() => setConfirming(false)}>
            Cancel
          </button>
        </div>
      ) : (
        <button type="button" className={s.tool} onClick={() => setConfirming(true)}>
          Delete all conversations
        </button>
      )}

      {onOpenVoice && (
        <>
          <h3>Voice</h3>
          <p className={s.plain}>
            Talk to her out loud. Speech is turned into text on this computer. Claude, or OpenRouter if you chose it, gets that text and a note that you said it aloud, with the same context as a typed message, never the sound.
          </p>
          <button type="button" className={s.tool} onClick={onOpenVoice}>
            Voice settings…
          </button>
        </>
      )}

      {onOpenPrivacy && (
        <>
          <h3>Privacy and memory</h3>
          <p className={s.plain}>See everything she collects and keeps, pause or turn it off, and edit or delete her memories.</p>
          <button type="button" className={s.tool} onClick={onOpenPrivacy}>
            Privacy and memory…
          </button>
        </>
      )}

      {note && (
        <p className={s.plain} role="status">
          {note}
        </p>
      )}
      <button type="button" className={s.send} onClick={onDone}>
        Done
      </button>
    </section>
  );
}
