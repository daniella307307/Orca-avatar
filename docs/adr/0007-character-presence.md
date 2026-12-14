# 0007. She looks present when you talk with her

Status: accepted. Built and tested on the scripted speech engine and the scripted assistant.

## Context

Phase 6 makes the twin feel present in a conversation. She should look like she is listening, thinking and talking, her mouth should follow her voice, and the chat should be reachable from the world window as well as the floating companion. Two rules from earlier phases hold: talking with her is not activity, and only her companion page holds the microphone and plays her voice (ADR 0006).

## Decision

### The conversation is an input to the avatar machine, not an event

`listening` and `talking` join the avatar states. They last as long as voice does, so they are not one-shot performances and no activity event says when they end. The machine takes one more input, `{ type: 'conversation', mode: 'listening' | 'thinking' | 'talking' | null, at }`, held as `MachineState.conversation`. It never goes on the activity bus, to main or into the history, so nothing about a conversation reaches the timeline.

`currentState` checks, in order:

1. a one-shot performance, so a dream celebration still plays over her talking;
2. the conversation mode, because talking with her means you are present, so it beats `resting`;
3. resting;
4. thinking from pending requests;
5. working;
6. reading;
7. idle.

A mode that is never cleared is dropped by a safety timeout (2 minutes listening, 10 minutes thinking or talking).

Phase 5a showed her thinking by emitting `request.started` and `request.settled` on the companion's bus. Those records went to main, so a chat turn looked like activity, and only the companion thought. That mapping is deleted.

### One derivation, in every window

Main already sends every window two things: `voiceChanged` (`VoiceStatus`) and `chatEvent`. `conversationMode` in `src/avatar/engine/conversation.ts` is a pure function over both, and `joinDesktopSession` wires it once, so the companion and the world derive the same mode from the same facts. Precedence:

1. `talking` while `VoiceStatus.saying` is true;
2. `listening` in voice phase `listening` or `hearing`;
3. `thinking` in phase `transcribing`, or while a chat turn runs (from `thinking` until `settled`);
4. none.

`saying` is the one new field on `VoiceStatus`. Main alone knows when her voice is playing, so the voice machine owns it: it turns true when the first sentence of a reply is sent to the speech engine, holds between sentences so she does not flicker back to thinking, and is false whenever the phase is not `speaking`. Before her first sentence she is still waiting on Claude and the chat turn shows `thinking`. The chat follower (`followChat`) is shared by the panel and the session, so a window that opens mid-turn starts out thinking.

Her chat input is marked `data-not-activity`, so focusing it is not read as editing. Without it the twin would hold a tablet and show `working` in every window whenever the chat box had the cursor, which is activity from talking to her.

### Where her mouth comes from

- **Poses.** `listening` leans her in with a tilt, a soft smile and raised brows. `talking` nods, gestures with small hand movements and smiles, and carries a gentle procedural mouth.
- **Companion.** It plays her voice, so `src/voice/lipsync.ts` reads the playback analyser each frame. Loudness is the time-domain RMS, eased with a fast attack and a slower release. The vowel comes from the spectral centroid over her voice band: low gives `ou` and `oh`, the middle `aa`, high `ee` and `ih`, blended between the two nearest. The analyser does no smoothing of its own, so the vowel trails the sound only by the lip sync's easing. The core is pure functions over number arrays and is tested with synthetic buffers. The companion sets a mouth source in `src/avatar/mouth.ts` while `saying` is true and clears it after, and `MuseVrm` takes the five vowel weights from it, overriding the pose's mouth.
- **World.** It plays no audio and has no source, so the mouth comes from the `talking` pose's procedural movement.
- **Not talking.** With no source, mouth weights come from the pose as before.
- **Reduced motion.** While she talks her mouth holds the `talking` pose's steady, slightly open shape in every window. The companion does not read her voice for it, because a mouth that follows a voice moves with every syllable.
- **Fallback.** The 2D portrait animates its mouth while she talks and raises her brows while she listens.

### The chat in both windows

The world's `/muse` page has a Chat tab, desktop only, so the web build is unchanged. It renders the same `ChatPanel` and settings. Wardrobe is still the default tab. Both windows follow main's chat events, so each shows the same conversation live, sending from either works, and the one-turn-at-a-time rule shows in both.

The microphone, Cancel and Stop buttons appear there too. `voiceListen`, `voiceFinish` and `voiceCancel` are allowed from any trusted ORCA page. A listen that does not come from her page shows the companion first, as the tray's Start listening does, because her page captures. Frames, played reports and microphone failures stay companion-only, and the microphone is still held only by her page and only while voice is on.

A message she could not keep goes back to one input only, named in `settled.returned.to`. A typed message goes back to the window it was typed in, which main knows from the sender. A spoken one goes back to the window whose microphone button started the listening, which main knows from the sender of `voiceListen`. The tray's Start listening counts as the companion. The voice machine keeps that window from the listen to the send, so a press it ignores, such as one while she is still transcribing, cannot send the words to another window. Each `ChatPanel` is told which window it is in. The compact companion has no `ChatPanel`, so a spoken message she could not keep is lost when the listening started there. She still says the problem aloud, as for any spoken turn.

## Consequences

- A new avatar state must be given a pose, a label and a line (or `null`) at compile time. Only a one-shot also needs a priority, because only one-shots are compared. `currentState` orders the other states.
- The world's twin and the companion cannot disagree about whether she is talking, because both read main's `saying`.
- Lip sync is coarse. It follows loudness and a rough vowel shape from the spectrum, and it was checked with synthetic buffers and the scripted engine's tone, not with a real voice.
