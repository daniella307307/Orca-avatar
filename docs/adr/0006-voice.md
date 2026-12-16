# 0006. Talking to her out loud

Status: accepted. Built and tested on a scripted speech engine. The real models are not downloaded yet, pending approval.

Amended by [ADR 0013](0013-openrouter-provider.md): the person may choose OpenRouter's free models instead of Claude. Wherever this record says something goes to Claude, it then goes to OpenRouter and to the company that runs the chosen model, which may log it or train on it as that company and the person's OpenRouter privacy settings allow.

## Context

Phase 5b adds voice to the companion. You press her microphone button and talk. Your speech becomes text on this computer, the text goes to Claude as a chat message (ADR 0005), marked as said aloud (see Spoken turns), and she speaks the reply in a voice made on this computer. The plan (section 2.8) fixes the rule: all speech processing is local, and only text goes to the model. Phase 5 adds a second one: models are downloaded only after you approve them, with their size shown.

Two constraints from the privacy requirements shape everything below. Voice is off by default, and the microphone is open only while she is listening, so the system's indicator shows exactly that time. No audio is ever written to disk or kept after it is transcribed.

## Decision

### One owner, two jobs for the page

Main owns all voice state, as with chat (ADR 0004). The companion page does two things and decides nothing:

- while main's status says she is `listening` or `hearing`, it holds the microphone open and sends 512-sample frames to main;
- while the status says `speaking`, it plays the audio main sends; any other phase makes it drop what it holds.

So "drop queued audio" is not a message: it is the status leaving `speaking`. Pages ask for things (`voiceListen`, `voiceFinish`, `voiceCancel`, `voiceSetEnabled` and the rest) and follow `voiceChanged`. Only her own page may send frames, report playback or report a microphone failure. Phase 6 lets any of our pages ask to listen, finish or cancel, and a listen from the world shows her first (ADR 0007). Setup and settings come from any of our pages. The contract is in `src/platform/contract.ts`, under `VoiceStatus`.

Because the page holds the microphone and the audio, main tells the controller when her page can no longer hold either. The companion window reports four things as `companion-away`: a main-frame navigation or reload after her first page, `render-process-gone`, `destroyed`, and her being hidden. Her first page load does not count, because listening can start from the tray before she has a page. While she listens, hears or transcribes, `companion-away` cancels: nothing is sent, and a transcript that arrives later is dropped. While she speaks, it silences the engine and drops the queue. The chat turn goes on as text, and voice is ready again. Without it, a reload mid-reply left voice in `speaking` for good, and hiding her while she listened kept the microphone open.

### The speech process, and why audio goes through main

The engine runs in an Electron `utilityProcess` (`orca-voice`, running `desktop/out/voice.js`). Main starts it when voice turns on and kills it when voice turns off, at quit, or when it crashes. A crash moves the phase to `failed` with the `process` problem, and nothing restarts it by itself. It is given only `PATH` and `LANG`, so an API key in main's environment never reaches it.

Audio goes microphone, page, main, process: about 31 messages a second of 2 KB. A direct page-to-process MessagePort would save a hop but give two routes and two trust boundaries. With main in the middle there is one route, main can drop frames while she is not listening, and the process takes commands only from main. Both directions are parsed against a typed protocol (`protocol.ts`): the process drops and logs a message that does not parse, and main does the same for what the process sends back.

The process is built from paths and numbers only (`EngineConfig`): it never sees the catalogue, the store or a URL, so nothing it is told can make it fetch anything.

The engine calls `vad.reset()` when a listening session starts and when one is cancelled. In sherpa-onnx, `clear()` empties only the queue of finished segments, while `reset()` also drops the samples the detector holds and its mark that speech has begun. With `clear()` alone, words from a cancelled session could be flushed into the next utterance and sent to Claude.

### The state machine

`machine.ts` is a pure transition table over the nine phases (`off`, `needs-models`, `starting`, `ready`, `listening`, `hearing`, `transcribing`, `speaking`, `failed`). For each phase it lists the events it answers; an event a phase does not list is ignored there, so a late report from the process or the companion cannot move her. Reducing an event returns the next state and a list of effects, which `controller.ts` carries out. The reply she is speaking is a field of the `speaking` phase and exists nowhere else.

- Listening times out after 8 seconds with nothing heard (`not-heard`, which clears itself after 4 seconds).
- Pressing the microphone while she speaks, or while any chat turn runs, stops her voice and the turn, then listens.
- `cancel` ends what she is doing without opening the microphone. While she listens, hears or transcribes it drops what was heard and sends nothing. While she speaks it silences her and stops her turn, and she does not listen.
- Only a turn the controller started is spoken. The chat channel passes text alone, so a page cannot mark a turn as spoken. Her reply follows chat events only while its own turn runs. Once that turn has settled she plays out what is queued and nothing more, so a typed turn that starts before her last sentence ends is never spoken, even when it calls a tool.
- A turn stopped from the chat (`stopped`) silences her too, and voice is ready again.
- A transcript that is empty, an annotation such as `[BLANK_AUDIO]`, or only "uh" and "hmm" is not sent.
- A recogniser that fails on one utterance is the `engine` problem ("Try again"), not `models`, which means the models would not load. A message chat refuses as `too-long` is `too-long`, and `empty` is `not-heard`. Like `not-heard` and `busy`, both end one try and clear themselves after 4 seconds.
- `speaking` begins when the message is sent, before chat has answered, so an event chat raises inside `send` (no credentials settles at once) is not missed. When a turn fails before she said anything she speaks her in-character line for it, so a spoken message never ends in silence.
- Events are queued and run to the end one at a time, so an effect that causes another event never runs inside the middle of the current one.

### Spoken turns

`send(text, { spoken: true })` adds one line to that turn's context note: it was said aloud, the reply will be read aloud, answer in one to three short plain sentences with no lists, headings, links or emoji. It is not in the persona or the tools, so the frozen prefix and its hash are unchanged and the byte-identical-prefix test holds. The note is stored with the turn and replayed as it was.

### Cancel and Stop

Beside her microphone, in the compact and the expanded layout, a second button shows while there is something to end. While she listens, hears or transcribes it is Cancel, an × named "Cancel, send nothing". While she speaks it is Stop, a square named "Stop talking". Both call `cancel`. The microphone button keeps its jobs: it sends what was heard while she listens, and stops her and listens while she speaks. Escape anywhere in her window presses the second button whenever it shows. In the compact layout it sits above the microphone, because the drag handle takes the middle of the bottom edge and her face is at the top. The tray has Stop listening while she listens and Stop talking while she speaks.

### Her reply, sentence by sentence

`sentences.ts` takes the chat's `streaming` text (the whole reply so far, each time) and a cursor, and returns the sentences that became complete. It does not split inside "Dr.", a version number or a list marker, treats a line break as the end of a phrase, keeps code blocks silent, and cuts a first sentence over 180 characters at its last comma so her first audio comes quickly. "No." is not on its list of abbreviations, so it ends a sentence. A tool call ends a round: the rest is spoken and the next round starts from empty text. At `settled` the rest is spoken. If a retried request changes text already spoken, nothing is said until the text carries on past it, because speech cannot be taken back and starting over would repeat her. Markdown, links, code and emoji are stripped before a sentence is spoken. A sentence longer than the process takes (4,000 characters, `TEXT_MAX` in `protocol.ts`) is said in pieces, cut at the last space before the limit. The process answers any `speak` it refuses with a speak error for that utterance, which main closes like any sentence that failed, so a refused sentence cannot leave the reply waiting.

Each sentence is an utterance. The engine makes them one at a time, streaming chunks; the companion schedules chunks back to back on the audio clock, so there is no gap within or between sentences, and reports each sentence played when its last chunk ends. The reply is over when the turn has settled and every sentence is reported played. An analyser sits on the output; Phase 6 reads it for lip sync (ADR 0007).

### Models

`catalog.ts` is a table: one entry per model with address, size, SHA-256, licence and the files the engine needs inside it. A model's job follows from its kind, so an entry cannot claim a role it does not do, and a model with no published digest cannot be selected (Whisper tiny is in the table and refused as a default for that reason). The defaults are Silero VAD, Moonshine tiny and Kokoro, marked provisional until the bench has measured them. Only a scripted test run (`ORCA_E2E_VOICE=scripted`) may read another catalogue from a file.

`store.ts` keeps one folder per model under `$XDG_DATA_HOME/orca/voice/` and puts a model there only whole. A download streams to a `.part` file while it is hashed, stops if more bytes arrive than the catalogue says, is kept only if the digest matches, is unpacked beside its final place with `tar --no-same-owner`, and is renamed in once every listed file exists. A crash leaves `.part` files and `.tmp` folders, which the next start deletes. Cancel aborts the transfer and removes the partial file. It also stops a `tar` that is unpacking (the abort signal goes to `execFile`), and the store checks the signal again before it renames a model into place, so nothing is installed after a cancel. A transfer that receives no bytes for 30 seconds fails as a network problem and keeps nothing. Progress reaches the pages four times a second.

The voice page lists each model with its size, source host and licence before anything is fetched, and has one Download button that names the size still to come. The approval is for the three together, with each size shown.

### The microphone gate

`lockDownSession` used to refuse every permission. It now asks one pure function that grants `media` for audio alone, to the companion's own page, in its main frame, from the app origin, while voice is on. Video, any other permission, the world window and a frame inside the page are refused, and the answer is taken fresh each time. The permission check handler and the device handler still answer no for everyone: `getUserMedia` needs neither. An AudioWorklet module served from `app://orca` is `'self'` for the CSP, which needed no change.

### Packaging

The addon is N-API and prebuilt, so it ships as files: `node_modules/sherpa-onnx-node` and `node_modules/sherpa-onnx-linux-x64` go into the app and are unpacked from the asar, where `sherpa-onnx.node` finds `libsherpa-onnx-c-api.so` and `libonnxruntime.so` beside it. The worker resolves the module with `createRequire` from beside its own file, which is right from source and packaged. `npmRebuild` is off.

### The bench

`npm run voice:bench -- --models <dir>` reports, for each model found under `<dir>`: load time and memory before and after; speech to text on every `test_wavs/*.wav` with real-time factor and word error rate where a transcript sits beside it; speech at 1, 2 and 4 threads for a short, a medium and a long sentence, with time to first audio; and the cost of one voice-activity window. It reads files and downloads nothing. `--dry-run` runs the whole harness against the scripted engine.

## Measured

On the Phase 3 machine (Ubuntu, Electron 45.7.0, Node 24.23 inside Electron):

- The addon is N-API and loads in Electron's main process and in a `utilityProcess` with no rebuild. Load took 4 ms and the child's RSS was 121 MiB with no model loaded (spike, before this phase).
- The built `voice.js` ran in a real utility process: it loaded sherpa-onnx 2.0.3, heard a tone burst, returned a transcript and a spoken sentence, and typed arrays crossed the message port intact.
- The desktop e2e drives the whole path with Chromium's fake microphone: the tone is heard, the scripted words reach chat as a spoken turn, the reply is spoken and reported played, and every microphone track is ended afterwards.
- The desktop e2e reloads her page the moment main hands it her first sound. Voice is ready again, no sentence is reported played, and the reply is stored. Before `companion-away`, the phase was still `speaking` after 60 seconds. It also presses Cancel while she listens, waits for the whole fake recording, and finds no message in the chat.
- `desktop/release/linux-unpacked` and the .deb hold all three native files outside `app.asar`. The .deb grew from 107 MB to 116 MB. The voice e2e passes against the packaged `linux-unpacked/orca` (`ORCA_E2E_APP`, `app.isPackaged` true): its speech process logged `sherpa-onnx 2.0.3` from the unpacked tree and the whole path ran. The .deb was not installed.

## Not measured

- Anything about a real model: load time, memory, real-time factor, word error rate, time to first audio, quality of the voice. No model has been downloaded. The defaults are guesses from the sizes and the upstream notes.
- The file names inside each archive, which come from the upstream examples. The store checks every listed file after extraction and fails by name if one is missing.
- Kokoro's speaker number (3, from upstream's speaker list), and the silence length that ends an utterance (0.7 s). Both are tunable and unheard.
- Whether the addon's chunks of speech need copying out. They are copied, which costs little; sherpa-onnx's own typings say to pass `enableExternalBuffer: false` for Electron, and that is what the engine does.
- The number of threads (2, for now) and the licence of the English lexicon Kitten would need (the release lists none, so the catalogue says `unknown`).
- How the real voice-activity model behaves with echo cancellation, and with a real microphone in a noisy room.

## Rejected

- **A direct page-to-process port.** One route with main in the middle keeps one owner and one trust boundary.
- **Speech to text in the page.** It would put the models in the renderer's memory and the work on its thread.
- **Keeping the microphone open.** It would defeat the indicator and the privacy rule. A wake word is 5c and stays off by default.
- **A message to tell the companion to drop audio.** The status already says it.
- **A shutdown message to the process.** It holds nothing worth saving, so it is killed.

## Consequences

- `main.js` gains the voice controller and the store; the new bundle is `voice.js` (12 KB). The package gains about 33 MB of native files. The speech process costs about 121 MiB while voice is on, before any model.
- `sherpa-onnx.node` ships with the upstream RPATH `$ORIGIN:/shared/build/install/lib`, read with `readelf -d`. Its two libraries have `$ORIGIN` alone. `$ORIGIN` is searched first, so the libraries beside it are the ones loaded. `/shared` does not exist on this machine, and creating it needs root, so another user cannot plant a library there. We ship the addon as published rather than patch it.
- Voice on or off and the speaking speed are saved like the other shell settings. Voice comes back on at the next start if it was left on.
- Phase 5c adds barge-in, the wake word, the device picker and the level meter on top of this. Phase 6a reads the output analyser.
