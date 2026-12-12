import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { CHAT_TEXT_MAX, type AssistantLink, type ChatEvent, type ChatLink, type VoiceLink } from '../../platform/contract';
import { CancelButton } from '../../voice/CancelButton';
import { voiceBubble } from '../../voice/labels';
import { MicButton } from '../../voice/MicButton';
import { useVoiceStatus } from '../../voice/useVoiceStatus';
import { ChatSettings } from './ChatSettings';
import { EMPTY_CHAT, fromSnapshot, PROBLEM_LINES, reduceChat, visibleLines, type ChatState } from './model';
import s from './Chat.module.css';

/**
 * The chat as main tells it: a snapshot, then every later event. Events that arrive before the
 * snapshot wait for it, and those it already holds are skipped, so the order they arrive in does not matter.
 */
export function useChat(link: ChatLink): ChatState {
  const [state, setState] = useState(EMPTY_CHAT);
  useEffect(() => {
    let mounted = true;
    let early: ChatEvent[] | null = [];
    const off = link.onEvent((event) => {
      if (early) early.push(event);
      else setState((current) => reduceChat(current, event));
    });
    void link
      .view()
      .then(fromSnapshot, () => EMPTY_CHAT)
      .then((start) => {
        if (mounted && early) setState(early.reduce(reduceChat, start));
        early = null;
      });
    return () => {
      mounted = false;
      off();
    };
  }, [link]);
  return state;
}

const SEND_ERRORS = { busy: 'She is still answering.', empty: 'Write something first.', 'too-long': `That is over ${CHAT_TEXT_MAX} characters.` } as const;

/** Everything a turn sends to Claude, named. The context note carries the time and the names; her tools add what they read or change. */
const NOTICE =
  'Sent to Anthropic’s Claude: your messages, the local time, her name and yours, and any reminders or dreams she reads or changes for you. Nothing else goes to Claude. History stays on this computer.';

export interface ChatPanelProps {
  readonly chat: ChatLink;
  readonly assistant: AssistantLink;
  readonly twinName: string;
  readonly voice?: { readonly link: VoiceLink; readonly openSetup: () => void };
}

/** Her chat: the conversation, the composer, and the chat settings behind a button. */
export function ChatPanel({ chat, assistant, twinName, voice }: ChatPanelProps) {
  const state = useChat(chat);
  const voiceStatus = useVoiceStatus(voice?.link ?? null);
  const voiceLine = voiceStatus && voiceBubble(voiceStatus);
  const [draft, setDraft] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const lines = visibleLines(state);
  const busy = state.turn !== null;
  const problem = state.problem && PROBLEM_LINES[state.problem];

  // A message she could not answer comes back to the input, unless something new was typed meanwhile.
  useEffect(() => {
    const returned = state.returned;
    if (returned) setDraft((current) => current || returned.text);
  }, [state.returned]);

  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [lines.length, state.turn?.streaming, problem]);

  async function send() {
    const text = draft;
    setDraft('');
    setHint(null);
    const result = await chat.send(text);
    if (!result.ok) {
      setDraft(text);
      setHint(SEND_ERRORS[result.error]);
    }
    input.current?.focus();
  }

  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (!busy) void send();
    }
  };

  if (settings) return <ChatSettings assistant={assistant} chat={chat} onDone={() => setSettings(false)} onOpenVoice={voice?.openSetup} />;

  return (
    <section className={s.chat} aria-label={`Chat with ${twinName}`}>
      <div className={s.tools}>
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
            {(state.problem === 'no-credentials' || state.problem === 'auth' || state.problem === 'model' || state.problem === 'rejected') && (
              <button type="button" className={s.tool} onClick={() => setSettings(true)}>
                Open chat settings
              </button>
            )}
          </li>
        )}
      </ol>
      <p className={s.notice}>{NOTICE}</p>
      {voiceLine && (
        <p className={s.voiceLine} role="status">
          {voiceLine}
        </p>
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
          <button type="submit" className={s.send} disabled={!draft.trim()}>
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
