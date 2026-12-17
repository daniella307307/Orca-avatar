import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ModeControl } from '../../context/ModeControl';
import { FocusControl } from '../../focus/FocusControl';
import { useMemories } from '../../context/useMemories';
import { describeShare, sharePreview, type Share } from '../../context/share';
import { CHAT_TEXT_MAX, type AssistantLink, type ChatLink, type ChatProblem, type ChatProvider, type ContextLink, type FocusLink, type MemoryLink, type OrcaWindow, type ShareLink, type VoiceLink } from '../../platform/contract';
import { CancelButton } from '../../voice/CancelButton';
import { voiceBubble } from '../../voice/labels';
import { MicButton } from '../../voice/MicButton';
import { MicIndicator } from '../../voice/MicIndicator';
import { useVoiceStatus } from '../../voice/useVoiceStatus';
import { ChatSettings } from './ChatSettings';
import { followChat } from './followChat';
import { EMPTY_CHAT, PROBLEM_PLAIN, PROBLEM_SAID, visibleLines, type ChatState } from './model';
import s from './Chat.module.css';

/**
 * The chat as main tells it: a snapshot, then every later event. Events that arrive before the
 * snapshot wait for it, and those it already holds are skipped, so the order they arrive in does not matter.
 */
export function useChat(link: ChatLink): ChatState {
  const [state, setState] = useState(EMPTY_CHAT);
  useEffect(() => followChat(link, setState), [link]);
  return state;
}

/** Problems the chat settings can fix, so the line comes with a way there. An empty reply is fixed there only by picking another free model. */
const FIXED_IN_SETTINGS: Readonly<Record<ChatProvider, ReadonlySet<ChatProblem>>> = {
  claude: new Set(['no-credentials', 'no-model', 'auth', 'model', 'rejected']),
  openrouter: new Set(['no-credentials', 'no-model', 'auth', 'model', 'not-free', 'rejected', 'empty']),
};

const SEND_ERRORS = {
  busy: 'She is still answering.',
  empty: 'Write something first.',
  'too-long': `That is over ${CHAT_TEXT_MAX} characters.`,
  'share-changed': 'The text from VS Code changed. Look at it again, then press Send.',
} as const;

/** The text VS Code handed over and is still waiting, or null. A new one replaces it, so the page follows main. */
export function useShare(link: ShareLink | undefined): Share | null {
  const [pending, setPending] = useState<Share | null>(null);
  useEffect(() => {
    if (!link) return;
    let current = true;
    // A change that arrives before the first answer is newer than it.
    let changed = false;
    const stop = link.onChange((next) => {
      changed = true;
      setPending(next);
    });
    void link.pending().then((first) => {
      if (current && !changed) setPending(first);
    });
    return () => {
      current = false;
      stop();
    };
  }, [link]);
  return link ? pending : null;
}

const SENT =
  'the chat so far with any text you send from VS Code and its language, ORCA’s instructions for her, what her tools read or change, and a note with the time and time zone, her name and yours if you set one, your mode and since when, any focus session you started, the kind of app in front of you if you turned that on, your memories, whether you spoke aloud, and whether memory is paused or mood guessing is off.';

/** Where every message goes, for whoever answers. */
const NOTICES: Readonly<Record<ChatProvider, string>> = {
  claude: `Sent to Anthropic’s Claude: ${SENT} Nothing else goes to Claude. History stays on this computer.`,
  openrouter: `Sent to OpenRouter and to the company that runs the free model you picked: ${SENT} Whether they may log it or train on it depends on that company and on your OpenRouter privacy settings (openrouter.ai/settings/privacy). Nothing else goes to them. History stays on this computer.`,
};

/**
 * Who answers, as main says, or null while main is being asked. Asked again whenever the chat starts over, which every switch of
 * provider does, and when settings close. Each ask forgets the last answer and only the newest answer counts, so the provider
 * a switch left behind is never on screen.
 */
function useProvider(assistant: AssistantLink, chat: ChatLink, settings: boolean): ChatProvider | null {
  const [provider, setProvider] = useState<ChatProvider | null>(null);
  useEffect(() => {
    if (settings) return;
    let latest = 0;
    const ask = () => {
      const asked = ++latest;
      setProvider(null);
      void assistant.status().then((status) => asked === latest && setProvider(status.provider));
    };
    ask();
    const stop = chat.onEvent((event) => {
      if (event.type === 'reset') ask();
    });
    return () => {
      latest = -1;
      stop();
    };
  }, [assistant, chat, settings]);
  return provider;
}

function UndoRemembered({ id, memories, undo }: { id: number; memories: readonly { readonly id: number }[] | null; undo: (id: number) => void }) {
  if (memories && !memories.some((m) => m.id === id)) return <span className={s.undone}>Removed</span>;
  return (
    <button type="button" className={s.undo} onClick={() => undo(id)}>
      Undo
    </button>
  );
}

export interface ChatPanelProps {
  readonly chat: ChatLink;
  readonly assistant: AssistantLink;
  readonly twinName: string;
  readonly place: OrcaWindow;
  readonly voice?: { readonly link: VoiceLink; readonly openSetup: () => void };
  readonly openPrivacy?: () => void;
  readonly context?: ContextLink;
  readonly focus?: { readonly link: FocusLink; readonly openSettings: () => void };
  readonly memory?: MemoryLink;
  readonly share?: ShareLink;
}

/** Her chat: the conversation, the composer, and the chat settings behind a button. */
export function ChatPanel({ chat, assistant, twinName, place, voice, context, focus, memory, share, openPrivacy }: ChatPanelProps) {
  const state = useChat(chat);
  const waiting = useShare(share);
  const memories = useMemories(memory);
  const voiceStatus = useVoiceStatus(voice?.link ?? null);
  const voiceLine = voiceStatus && voiceBubble(voiceStatus);
  const [draft, setDraft] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const lines = visibleLines(state);
  const busy = state.turn !== null;
  const provider = useProvider(assistant, chat, settings);
  const problem = state.problem && { said: PROBLEM_SAID[state.problem], plain: provider && PROBLEM_PLAIN[provider][state.problem] };

  // A message she could not answer comes back to the input, unless something new was typed meanwhile.
  useEffect(
    () =>
      chat.onEvent((event) => {
        if (event.type === 'settled' && event.returned?.to === place) {
          const { text } = event.returned;
          setDraft((current) => current || text);
        }
      }),
    [chat, place],
  );

  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [lines.length, state.turn?.streaming, problem, state.closed]);

  async function send() {
    const text = draft;
    setDraft('');
    setHint(null);
    const result = await chat.send(text, waiting?.id);
    if (!result.ok) {
      setDraft(text);
      setHint(SEND_ERRORS[result.error]);
    }
    input.current?.focus();
  }

  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (!busy && (draft.trim() || waiting)) void send();
    }
  };

  if (settings) return <ChatSettings assistant={assistant} chat={chat} onDone={() => setSettings(false)} onOpenVoice={voice?.openSetup} onOpenPrivacy={openPrivacy} />;

  return (
    <section className={s.chat} aria-label={`Chat with ${twinName}`}>
      <div className={s.tools}>
        {context && <ModeControl link={context} className={s.mode} selectClassName={s.modeSelect} />}
        {focus && <FocusControl link={focus.link} openSettings={focus.openSettings} />}
        <button type="button" className={s.tool} onClick={() => void chat.newChat()} disabled={lines.length === 0 && !busy}>
          New chat
        </button>
        <button type="button" className={s.tool} onClick={() => setSettings(true)}>
          Chat settings
        </button>
      </div>
      <ol ref={list} className={s.lines} aria-label="Conversation" aria-live="polite">
        {lines.length === 0 && !problem && <li className={s.empty}>Say hi to {twinName}.</li>}
        {lines.map((line) => (
          <li key={line.id} className={s[line.kind]}>
            {line.text}
            {memory && line.memoryId !== undefined && <UndoRemembered id={line.memoryId} memories={memories} undo={(id) => void memory.undo(id)} />}
          </li>
        ))}
        {busy && !state.turn?.streaming && (
          <li className={s.typing} aria-label={`${twinName} is thinking`}>
            <span />
            <span />
            <span />
          </li>
        )}
        {problem && (
          <li className={s.problem} role="status">
            <p>{problem.said}</p>
            {problem.plain && <p className={s.plain}>{problem.plain}</p>}
            {state.problem && provider && FIXED_IN_SETTINGS[provider].has(state.problem) && (
              <button type="button" className={s.tool} onClick={() => setSettings(true)}>
                Open chat settings
              </button>
            )}
          </li>
        )}
        {state.closed && !busy && <li className={s.closed}>Your next message starts a new chat, so what she forgot is not sent again.</li>}
      </ol>
      {provider && <p className={s.notice}>{NOTICES[provider]}</p>}
      <MicIndicator status={voiceStatus} className={s.micIndicator} />
      {voiceLine && (
        <p className={s.voiceLine} role="status">
          {voiceLine}
        </p>
      )}
      {waiting && (
        <section className={s.attachment} aria-label="Text from VS Code, waiting">
          <p className={s.attachmentTitle}>From VS Code: {describeShare(waiting)}</p>
          <pre className={s.preview}>{sharePreview(waiting.text)}</pre>
          <p className={s.attachmentNote}>Nothing is sent until you press Send. It goes with your next message.</p>
          <div className={s.attachmentActions}>
            <button type="button" className={s.send} aria-label="Send the text from VS Code" disabled={busy} onClick={() => void send()}>
              Send
            </button>
            <button type="button" className={s.tool} aria-label="Discard the text from VS Code" onClick={() => void share?.discard(waiting.id)}>
              Discard
            </button>
          </div>
        </section>
      )}
      <form
        className={s.composer}
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        {/* Opening the chat is asking to type: the cursor starts here. */}
        <textarea
          ref={input}
          autoFocus
          data-not-activity
          className={s.input}
          aria-label={`Message ${twinName}`}
          placeholder={`Message ${twinName}…`}
          rows={2}
          maxLength={CHAT_TEXT_MAX}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKey}
        />
        {voice && <CancelButton voice={voice.link} status={voiceStatus} className={s.mic} />}
        {voice && <MicButton voice={voice.link} status={voiceStatus} twinName={twinName} onSetup={voice.openSetup} className={s.mic} />}
        {busy ? (
          <button type="button" className={s.stop} onClick={() => void chat.stop()}>
            Stop
          </button>
        ) : (
          <button type="submit" className={s.send} disabled={!draft.trim() && !waiting}>
            Send
          </button>
        )}
      </form>
      {hint && (
        <p className={s.hint} role="alert">
          {hint}
        </p>
      )}
    </section>
  );
}
