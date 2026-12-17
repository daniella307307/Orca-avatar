# 0011. Interrupting her, a wake word, and voice settings

Status: accepted. Built and tested on the scripted engine. No keyword spotter has been downloaded or run, and the real models of ADR 0006 are still unmeasured.

## Context

ADR 0006 opens the microphone for one utterance, only while she listens, and says a wake word and the rest of Phase 5c would come later. This phase adds three things on top of it.

- **Interruption.** Talking while she talks stops her, and she listens.
- **A wake word.** Saying "Hey Orca" does what her microphone button does.
- **Voice settings.** An input device picker, and a microphone test with a level meter.

The person's rules bind all three: opt-in, say what is collected, give pause and disable controls, keep sensitive processing local, and download a model only after they approve it with its size shown. Interruption and the wake word are off by default. The wake word is the first time the microphone is open when the person pressed nothing, so it gets the strictest treatment: an indicator that cannot be mistaken for listening, and a pause that works from three places.

## Decision in one paragraph

The question "what is the microphone for right now" gets one answer, computed in `machine.ts` from the state and nothing else: `microphoneUse(machine)`. The status carries it, her page opens the microphone exactly when it is not `none`, and main sends the speech process a `watch` command whenever the answer moves between the two watching uses. The page decides nothing. Frames still go page, main, process, and main drops them in any use that does not want them.

## Data shapes

### In the contract (`src/platform/contract.ts`)

```ts
type VoiceRole = 'vad' | 'stt' | 'tts' | 'wake';            // 'wake' is new

type MicrophoneUse =
  | 'none'        // closed
  | 'utterance'   // she is listening or hearing (5b, unchanged)
  | 'interrupt'   // she is talking and the switch is on: frames go to the detector only
  | 'wake-word'   // she is ready and the wake word is on: frames go to the spotter only
  | 'test';       // the person pressed Test microphone: levels only, nothing leaves her page but numbers

interface VoiceDevice { id: string; label: string }

interface VoiceModel { /* as before, plus */ selectable: boolean }   // false: no published digest

interface VoiceStatus { /* as before, plus */
  microphone: MicrophoneUse;
  startedBy: 'press' | 'wake-word' | 'interrupt' | null;   // what opened the listen; null unless microphone is 'utterance'
  interrupt: boolean;                       // the switch; default false
  wake: {
    on: boolean;                            // the switch; default false
    paused: boolean;                        // the person paused it; remembered until resumed
    contextPaused: boolean;                 // Pause context is running
    failed: WakeFailure | null;             // why it stopped by itself; cleared by flipping the switch, voice or the model
    model: VoiceModel | null;               // the spotter, apart from the three; null when the catalogue has none
  };
  input: { chosen: VoiceDevice | null; devices: readonly VoiceDevice[] };   // chosen is remembered, devices is what her page last saw
}

type WakeFailure = 'spotter' | 'microphone';   // in wake.failed, not a VoiceProblem: it outlasts presses
```

`VoiceLink` gains `setInterrupt(on)`, `setWake(on)`, `pauseWake(paused)`, `downloadWake()`, `cancelWakeDownload()`, `chooseInput(device | null)`, `testMicrophone()`, `reportDevices(devices)` and `reportLevel(level)` (the last two are her page only), and `onLevel(listener)`. Levels are not part of the status: they are a number from 0 to 1 about ten times a second, sent only while the use is `test`, so the status does not change ten times a second.

### In the machine (`desktop/src/voice/machine.ts`)

`Core` gains these fields, all plain data:

```ts
interface Core { /* as before, plus */
  interrupt: boolean;      // switch
  wake: boolean;           // switch
  wakePaused: boolean;     // the person's pause
  contextPaused: boolean;  // main reports Pause context
  wakeModel: boolean;      // the spotter is installed and selectable
  wakeFailed: WakeFailure | null;   // the spotter or the microphone failed for it since the switch, voice or the model was last flipped
  shown: boolean;          // her window is shown, so her page can hold the microphone
  testing: boolean;        // true only in `ready`; any transition out clears it
}
```

A listening session (`listening`, `hearing`, `transcribing`) also carries `by: 'press' | 'wake-word' | 'interrupt'`, what opened it.

There is no new phase. A test is a sub-state of `ready`, and the two watches are derived from existing phases, because neither changes what she is doing. The pure function `microphoneUse` is the whole rule:

| use | when |
|---|---|
| `utterance` | phase is `listening` or `hearing` |
| `interrupt` | phase is `speaking`, her voice has begun (`reply.saying`), and `interrupt` is on |
| `test` | phase is `ready` and `testing` |
| `wake-word` | phase is `ready`, not `testing`, `wake`, `wakeModel`, `shown` hold, `chatBusy`, `wakePaused`, `contextPaused` do not, and `wakeFailed` is null |
| `none` | everything else |

New events: `set-interrupt`, `set-wake`, `wake-paused`, `context-paused`, `wake-model`, `window` (shown or hidden), `test`, `test-end`, `barge-in`, `wake-heard`, `watch-failed`. `barge-in` is answered only in `speaking` while the use is `interrupt`. `wake-heard` is answered only in `ready` while the use is `wake-word`. Anywhere else both are ignored, so a late report after a pause, a cancel or a hide moves nothing. Both end in `listening` exactly as `listen` does, from `companion`, because only her page holds the microphone. `test` is answered only in `ready`, and `listen` or a hide ends it.

New effects: `engine-watch { use: 'interrupt' | 'wake-word' | null }`, `engine-listen { carry: boolean }`, and a third timer name `test` (4 seconds). `reduce` appends `engine-watch` after every step whose `microphoneUse` moved into, out of, or between the two watching uses. That is one place, derived from the state, so no transition can forget to start or stop a watch, and the open microphone cannot disagree with the process.

### In the protocol (`desktop/src/voice/protocol.ts`)

```ts
ToWorker   += { type: 'watch'; use: 'interrupt' | 'wake-word' | null; wake?: WakeConfig }
              { type: 'listen'; carry?: true }                    // carry: start from the words that interrupted her
FromWorker += { type: 'barge-in' } | { type: 'wake-heard' }
              { type: 'error'; stage: 'watch'; message: string }

WakeConfig = { files: { encoder, decoder, joiner, tokens, keywords: absolute path }; threads: number }
```

`WakeConfig` is paths and a number. The keyword text is not sent. It sits in a file in the model's own folder (see the catalogue), so the process is still built from paths and numbers only and nothing it is told can make it fetch anything.

### In the catalogue (`desktop/src/voice/catalog.ts`)

A new family `kws` (role `wake`) with files `encoder`, `decoder`, `joiner`, `tokens` and `keywords`. An entry of that family also carries `keywords`, the text of the keywords file. The store writes that file into the model's folder before its completeness check, like a file the archive held, so a crashed install still leaves nothing behind. `selection.wake` is optional. A wake entry with no published digest is listed and not selectable, as Whisper tiny is for speech to text.

## The decisions

### Interruption

While the switch is on and she is saying a reply, her page holds the microphone, with echo cancellation, noise suppression and gain control exactly as for listening. Main forwards the frames. The process runs the voice-activity model on them and does nothing else: no transcription, no spotter, nothing sent.

- **Minimum length.** Speech must last 13 consecutive frames (about 416 ms) to count. The frames count only once Silero itself reports speech, after its own 0.25 s onset, so the speech needed is about two thirds of a second. A cough, a chair and a short "mm-hm" are shorter. **Unmeasured:** the number is a guess from typical backchannel lengths.
- **Her own voice.** Three guards. (1) Echo cancellation in the capture, as today. (2) A grace of 20 frames (about 640 ms) after the watch starts, during which frames are dropped: the canceller has not converged on her first syllable. (3) The 416 ms minimum, because residual echo is usually broken up and a person talking is not. A fourth guard was rejected, a level floor, because with no measured level of her voice at this microphone any floor is a guess that would sometimes make interruption fail silently. **Unmeasured in a real room, on any real speaker.** The switch is off by default partly for this reason.
- **Do the interrupting words start the new utterance? Yes.** Without them the new utterance begins in the middle of a word or a sentence, a chopped message goes to Claude or OpenRouter, and the person has to repeat themselves, which is the thing interruption is for. The process keeps the last 24 frames (about 770 ms) of the watch in a ring in its own memory and nowhere else. When the interruption fires, the next `listen` carries that ring into the new session; any other `listen`, an `abort`, or a new watch drops it. A `silence` leaves it, because the barge-in silences her just before the `listen` that carries it. So audio heard while she talks lives for at most the time she talks plus the 770 ms ring, is never written, is never transcribed unless the interruption fires, and is then the person's own words, spoken to interrupt her. The cost: the ring can hold a trace of her own voice. The carried audio goes through the same recogniser as everything else, and the 640 ms grace keeps most of it out.
- **What it does.** `barge-in` in `speaking` is `listen` from the microphone button: it stops her voice and her turn (`hush`) and opens a listening session. Her page already has the microphone open, so there is no gap.
- She is thinking, not talking, until her first sentence is sent to the engine. Interruption does not watch until `saying`, and the microphone is not open before it.

### The wake word

- **The model.** `sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01-mobile.tar.bz2` from the `kws-models` release of `k2-fsa/sherpa-onnx`, 15,667,804 bytes, English, small enough for the plan's 15 MB line. Its size is from the release asset metadata at `api.github.com`. That metadata has no digest for it (its `digest` field is null), so the entry was first listed and not selectable. The person then approved reading the release's `checksum.txt`, which lists `2e6ac257…864d` for it, and that is the entry's `sha256`, so it is selectable and the download is checked against it like any other. ORCA has not downloaded or run the model itself. The file names inside its archive are guesses from upstream's examples, checked only at the first download: a wrong one fails as `unpack` after the 15.7 MB arrive. "Hey orca" is an open-vocabulary keyword (no training), written as tokens in `keywords.txt`. **The token split is a guess** at the model's BPE pieces and is checked at the first real run: a token missing from `tokens.txt` makes the spotter fail to start, which is the wake word failure below. The installed addon (sherpa-onnx-node 2.0.3) does not throw for a missing piece: it prints "Encode keywords failed." and ends the whole speech process. So before it loads the spotter, the process checks every piece of the keywords line against `tokens.txt`, and a missing piece, or a file it cannot read, fails the watch with a line naming the piece. Voice keeps working with the button, and nothing retries the watch until the switch is flipped.
- **The approval.** The voice page lists it with size, source host and licence, and has its own Download button. It is not part of the three-model download and the store downloads it separately. Nothing fetches it otherwise.
- **When the microphone is open for it.** Exactly the `wake-word` row above: the switch is on, voice is on, the model is installed and selectable, nothing pauses it, her window is shown, and she is `ready` with no chat turn running. While she answers a typed message she is busy, so the microphone closes for the wake word and opens again when the turn ends; a hit can then never throw a typed reply away. It closes the moment any of them stops holding. Frames go only to the spotter. The process keeps no audio.
- **When it hears the phrase.** `wake-heard` starts a listening session as if the button had been pressed. The microphone stays open across the change (`wake-word` to `utterance`), so her page does not reopen it. But the wake path carries nothing: frames after the phrase, until the spotter reports it and the listen starts, are dropped. Words that follow "Hey Orca" without a pause can lose their start, so a short pause after the phrase is safer. Unmeasured.
- **Hidden means off.** Her page cannot hold a microphone while her window is hidden, so a hidden window is not `shown` and the use is `none`. The wake word waits for her to be shown again. Nothing keeps the microphone elsewhere.
- **Pause and disable.** The switch disables it and is remembered. Pause stops it without turning the switch off. The tray, the voice page and the privacy page pause and resume it, and the tray and the privacy page also turn it off. Pause is remembered and lasts until the person resumes it, across restarts, because that is how the same app's Pause context works and how a person reads a pause button. An earlier version of this ADR forgot the pause at restart, so ORCA could autostart with her shown and open the microphone for the wake word with nothing pressed. Every control says so in its words ("Pause wake word until I resume"), and so does the voice page's paused line. A stored pause that cannot be read counts as paused. A pause, a resume or either switch is applied before it is saved, so a save that fails still applies it for this run. The status then marks that setting unsaved until it matches what is stored again, and the voice page, the privacy page and the tray say beside its control that the change lasts only until ORCA quits. A listen the wake word opened belongs to the wake word: pausing it, turning it off or pausing context ends that listen at once, and nothing heard in it is transcribed or sent. A listen the person pressed for is their own request, so these controls leave it alone.
- **Does Pause context pause it? Yes.** Pause context is the person's one "stop paying attention to me" control. The wake word is the only thing here that listens when nothing was pressed, so it is the thing most likely to be what they meant to stop. Main reports the pause to the machine each time context changes, including when a timed pause ends. A pressed microphone button still works during a context pause, because that is a request, not a standing listen.
- **If the spotter cannot start** (missing token, missing file, the addon), the process reports a `watch` error and the machine sets `wakeFailed` to `spotter`. If her page cannot open the microphone for it, the machine sets `microphone`. Either way the use goes to `none`, and the status carries the failure as `wake.failed`, so the Wake word card says what failed and what to do. It is not a `VoiceProblem`, because those clear at the next press, and an earlier version lost the only sign of the failure that way while the switch still showed on. Turning the switch off and on, turning voice off and on, or a change of model clears it and lets the wake word try again. The indicator must never claim an open microphone that nothing listens to.

### The indicator

`microphoneUse` and what opened the listen are the only sources. The status carries both, as `microphone` and `startedBy` (`press`, `wake-word` or `interrupt` while the use is `utterance`, otherwise null). Wherever the use is not `none`, and is not a listen the person pressed for, four places show it, in words that name what it is for, in a colour and shape that a pressed listen does not use (a steady amber ring and the label, where a pressed listen is the pulsing bubble). A listen the wake word or speaking over her opened keeps the banner and says why: "Listening because you said 'Hey Orca'" and "Listening because you spoke over her". The press is the one exception, because the person asked for it. An earlier version of this ADR hid the banner for every listen, so it vanished at the moment capture for the chat began without a press.

- on her: compact and expanded layouts;
- in the tray: the tooltip changes from "ORCA" to "ORCA: microphone open, waiting for 'Hey Orca'", and the menu gets a disabled line with the same words, with Pause and Turn off next to it;
- on the voice page, beside the switches;
- on the privacy page, in a new Voice card.

`labels.ts` holds the words, one table keyed by what the microphone is open for, so a test can assert all four places read from it.

### Voice settings, and where the microphone lives

ADR 0006 lets only her page hold the microphone, and her page is in the companion window. The voice page is in the world window. Two ways to reach a device list and a level.

**A. Relay through main, as numbers and labels only (chosen).** Her page enumerates devices and measures levels, and reports `{ id, label }` pairs and a 0-to-1 number. Main validates them, keeps the list, and shows them to every window. The picker is the voice page's; the choice is main's, remembered in the shell settings and given back to her page in the status; her page opens that device, and on `OverconstrainedError` or `NotFoundError` it opens the default and the status line says the chosen one is missing. If the device goes away while open (its track ends, or the stream goes inactive), her page opens the default at once for the same use, and moves back to the chosen device when a device change lists it again. If the default ends too, her page reports that the microphone failed, so no banner says open over a dead capture. Chromium's ended track on a real unplug is untested here; the tests use a fake stream whose track ends.

**B. Widen the gate to the world window's voice page.** Rejected:

- It makes two possible owners of the microphone, so "who holds it" needs an answer for each pair of states: world testing while she listens, world testing while she is hidden, two pages asking.
- The gate would need a route check inside a single-page app's window, which is a path in the URL the page controls, to tell the voice page from the other nine.
- One route (page, main, process) and one trust boundary is what ADR 0006 chose, and nothing here needs more than a list of names and a number.
- It would give a world page a live microphone stream, which is more than a name and a number.

The gate keeps its rule: audio only, her page only, main frame, app origin, only while voice is on. `getUserMedia` with a `deviceId` constraint is still audio from her page.

One change to how the rule is applied, found by running it. The session's permission check handler used to refuse everything, and Chromium then gives a page blank device ids and labels, so the picker had nothing to list. The check handler now answers the same rule for an audio check (Electron reports audio and video as separate checks). That reveals device names to her page while voice is on, and captures nothing. Chromium gates the names of audio outputs on the same audio check, so her page can read the speakers' names as well as the microphones' (measured on the fake microphone: 3 of 3 outputs named while voice was on, none while it was off). ORCA's code keeps only the inputs: her page reports only `audioinput` devices to main, so speaker names go nowhere. Video and every other check stay refused, so camera names stay blank, and the world window reads no names at all.

Consequences of A, stated plainly:

- **Test microphone needs her window shown and voice ready.** Otherwise the button is disabled with the reason. A test opens her microphone for 4 seconds with the `test` use, shows the level, keeps nothing, and sends nothing to the process: her page computes a level from each frame and drops the frame.
- **The device list is only known after her page has opened a microphone.** Chromium withholds device labels until a stream is open. The page reports the list whenever it opens one and on `devicechange` while one is open. Before the first test, the picker shows the default and the remembered choice, with a line saying so. A test is also how the person refreshes the list.
- The list holds ids and labels. A label can be personal ("Daniella's headset"). It stays in main's memory and the windows, and is not stored, except the one the person chose, which is stored with its id so the picker can name a device that is unplugged.

### Settings stored

`shell.voice.interrupt`, `shell.voice.wake` (both `false` unless `"true"`), `shell.voice.wake-paused` (`false` when absent or `"false"`, paused for anything else or when it cannot be read) and `shell.voice.input` (JSON `{ id, label }` or absent).

## Not measured

- Every accuracy figure: how often the spotter hears "Hey Orca", how often it hears it when it was not said, and what it costs in CPU while the microphone is open. No spotter has been downloaded.
- The keyword token split and the spotter's threshold (0.25) and score (1.0). Defaults from the upstream examples.
- The interruption numbers (416 ms, 640 ms grace, 770 ms ring), and whether her voice triggers it on any real speaker, microphone or room.
- Whether the microphone indicator the desktop shows is the same for a wake-word stream as for a listening stream. It should be, since both are `getUserMedia`.

## Rejected

- **A wake-word-only phrase for interruption** ("stop", "wait"). A second vocabulary, and the spotter would run while she talks.
- **Transcribing what is heard while she talks, to decide whether it is an interruption.** It sends no audio anywhere, but it runs speech to text on something nobody chose to say to her.
- **Starting the new utterance empty.** See the interruption decision.
- **A second voice-activity detector with a higher threshold for watching.** Costs memory and has a threshold nobody has measured. The 416 ms minimum and the grace do the same job with numbers that are visible in one file.
- **A new `watching` phase.** The use is a function of the phases we have. A phase would need every one of its neighbours to say what it does.
- **Forgetting the pause at restart.** See the wake word.
- **Opening the microphone for the picker.** The list comes only from a stream the person asked for or that the use already has open.

## Consequences

- `machine.ts` stays one pure table plus one pure function. `controller.ts` gains the effects and the device list. The process gains `watch`.
- The status grows by six fields. Pages that ignore them lose nothing.
- Her window must be shown for the wake word. A person who hides her and expects the wake word will find it off, and the voice page says so. The tray says nothing for a hidden window; it shows only an open microphone.
- With the wake word on and her ready, the system's microphone indicator is on all the time. That is the honest cost of the feature and the reason the in-app indicator says what it is for.
