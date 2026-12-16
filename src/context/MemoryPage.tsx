import { useEffect, useId, useRef, useState } from 'react';
import { Button, Card } from '../design/ui';
import p from '../modules/pages.module.css';
import type { ChatLink, ContextLink, MemoryLink } from '../platform/contract';
import { ContextTabs, PauseControls, Switch } from './controls';
import { usePrivacy } from './hooks';
import { MEMORY_KINDS, MEMORY_KIND_LABELS, MEMORY_LIMIT, MEMORY_PROBLEMS, MEMORY_TEXT_MAX, type Memory, type MemoryError } from './memory';
import { useMemories } from './useMemories';
import s from './Privacy.module.css';

const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

function Row({ memory, link }: { memory: Memory; link: MemoryLink }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [problem, setProblem] = useState<MemoryError | null>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const backToEdit = useRef(false);

  // The editor that had focus is gone, so focus goes back where the edit began.
  useEffect(() => {
    if (draft !== null || !backToEdit.current) return;
    backToEdit.current = false;
    editButton.current?.focus();
  }, [draft]);

  function close() {
    backToEdit.current = true;
    setDraft(null);
    setProblem(null);
  }

  async function save() {
    if (draft === null) return;
    const result = await link.edit(memory.id, draft);
    if (result.ok) close();
    else setProblem(result.error);
  }

  if (draft === null) {
    return (
      <li className={s.memory}>
        <span className={s.memoryText}>{memory.text}</span>
        <span className={s.when}>{day.format(memory.createdAt)}</span>
        <Button ref={editButton} aria-label={`Edit: ${memory.text}`} onClick={() => setDraft(memory.text)}>
          Edit
        </Button>
        <Button aria-label={`Delete: ${memory.text}`} onClick={() => void link.remove(memory.id)}>
          Delete
        </Button>
      </li>
    );
  }
  return (
    <li className={s.memory}>
      <form
        className={s.edit}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <input className={s.select} aria-label="Memory text" maxLength={MEMORY_TEXT_MAX} value={draft} onChange={(event) => setDraft(event.target.value)} autoFocus />
        <Button type="submit" variant="primary" disabled={!draft.trim()}>
          Save
        </Button>
        <Button onClick={close}>Cancel</Button>
      </form>
      {problem && (
        <p role="alert" className={s.problem}>
          {MEMORY_PROBLEMS[problem]}
        </p>
      )}
    </li>
  );
}

export default function MemoryPage({ memory, context, chat }: { memory: MemoryLink; context: ContextLink; chat: ChatLink }) {
  const memories = useMemories(memory) ?? [];
  const privacy = usePrivacy();
  const [confirming, setConfirming] = useState(false);
  const [alsoChats, setAlsoChats] = useState(false);
  const confirmation = useRef<HTMLDivElement>(null);
  const forgetButton = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);
  const emptyMessage = useRef<HTMLParagraphElement>(null);
  const focusWhenEmpty = useRef(false);
  const warning = useId();

  // Opening the confirmation replaces the button that had focus, and closing it brings the button back.
  useEffect(() => {
    if (confirming) confirmation.current?.focus();
    else if (wasConfirming.current) forgetButton.current?.focus();
    wasConfirming.current = confirming;
  }, [confirming]);

  useEffect(() => {
    if (memories.length > 0 || !focusWhenEmpty.current) return;
    focusWhenEmpty.current = false;
    emptyMessage.current?.focus();
  }, [memories.length]);
  return (
    <div className={p.page}>
      <header className={p.header}>
        <div>
          <div className={p.eyebrow}>Desktop</div>
          <h1 className={p.title}>What she remembers 🧠</h1>
        </div>
        <ContextTabs />
      </header>

      <Card className={s.card}>
        <h2 className={p.sectionTitle}>Her memories</h2>
        <p>
          She keeps something only when you ask her to, or share something plainly meant to be kept, and you see each one as it is saved. The list goes to Claude, or to OpenRouter if you chose it, when a conversation starts and again after an Undo, the end of a memory pause, a change to mood guessing or a restart of ORCA, so she can use it. Editing or deleting one, pausing memory or forgetting everything ends your current chat with her, so nothing you took back is sent again, unless ORCA cannot save the end of the chat, as on a full disk, and restarts before it can. She keeps no health details and no passwords. Up to {MEMORY_LIMIT} memories of {MEMORY_TEXT_MAX} characters, on this computer only.
        </p>
        <p className={s.muted}>
          Editing or deleting a memory here does not take its text out of stored chats: the chat where she saved it and every chat the list went to keep it until they are deleted, by Delete all conversations in her chat settings or once they are older than the number of days set there.
        </p>
        {memories.length === 0 ? (
          <p ref={emptyMessage} tabIndex={-1} className={s.muted}>
            She has not saved anything yet.
          </p>
        ) : (
          MEMORY_KINDS.map((kind) => {
            const group = memories.filter((m) => m.kind === kind);
            return group.length === 0 ? null : (
              <section key={kind} aria-label={MEMORY_KIND_LABELS[kind]}>
                <h3>{MEMORY_KIND_LABELS[kind]}</h3>
                <ul className={s.memories}>
                  {group.map((m) => (
                    <Row key={m.id} memory={m} link={memory} />
                  ))}
                </ul>
              </section>
            );
          })
        )}
      </Card>

      <Card className={s.card}>
        <h2 className={p.sectionTitle}>Pause memory</h2>
        <p>While paused she neither saves nor uses memories. They stay here, and she is told memory is paused.</p>
        <PauseControls scope="memory" link={context} name="Memory" />
      </Card>

      <Card className={s.card}>
        <h2 className={p.sectionTitle}>Her guesses about your mood</h2>
        <p>She may guess how you feel from what you say to her, never from what you do. She says the guess out loud so you can correct it, and keeps one only if you confirm it. A kept guess appears above under moods. While this is off, she is told not to guess, and from your next message the moods she kept are left out of what she is told; messages already in your current chat keep what they were sent with until you start a new chat. Kept moods stay above for you to delete.</p>
        <Switch label="Let her guess my mood" checked={privacy.guessMood} onChange={(on) => void context.set('guessMood', on)} />
      </Card>

      <Card className={s.card}>
        <h2 className={p.sectionTitle}>Forget everything</h2>
        {confirming ? (
          <div ref={confirmation} tabIndex={-1} className={s.confirm} role="group" aria-label="Confirm forgetting everything" aria-describedby={warning}>
            <p id={warning}>
              <strong>This deletes all {memories.length} memories and ends your current chat. It cannot be undone.</strong>
            </p>
            <label className={s.switch}>
              <input type="checkbox" checked={alsoChats} onChange={(event) => setAlsoChats(event.target.checked)} />
              <span>Also delete all conversations</span>
            </label>
            <div className={s.actions}>
              <Button
                variant="primary"
                onClick={() => {
                  focusWhenEmpty.current = true;
                  void memory.forgetAll();
                  if (alsoChats) void chat.deleteAll();
                  setConfirming(false);
                }}
              >
                Forget everything
              </Button>
              <Button onClick={() => setConfirming(false)}>Cancel</Button>
            </div>
          </div>
        ) : (
          <div className={s.actions}>
            <Button
              ref={forgetButton}
              onClick={() => {
                setAlsoChats(false);
                setConfirming(true);
              }}
              disabled={memories.length === 0}
            >
              Forget everything…
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
