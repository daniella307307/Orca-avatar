import { loadConfig } from '@anthropic-ai/sdk/lib/credentials';
import { app, powerMonitor, protocol, screen, type WebContents } from 'electron';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MODULE_NAMES } from '../../src/app/modules';
import { COMPANION_SHOWN_KEY, IPC } from '../../src/platform/contract';
import { EXTENSIONS_KEY, NO_EXTENSIONS, type ExtensionStatus } from '../../src/context/extensions';
import { PAUSE_NAMES, PAUSE_SCOPES, describePause, PAUSE_FIELDS } from '../../src/context/privacy';
import { getItems } from '../../src/wardrobe/registry';
import { createAppCategory, parseHoldMs, systemWatch } from './context/appCategory';
import { createContext } from './context/context';
import { createVscodeShare, shareDir } from './context/vscodeShare';
import { createMemory } from './context/memory';
import { createFocus, parseMinuteMs } from './focus/focus';
import { createFocusNotices } from './focus/notify';
import { createFocusScheduler } from './focus/scheduler';
import { createAssistant, OPENROUTER_KEY, PRUNE_EVERY_MS } from './assistant/assistant';
import { createCredentials, savedSecret } from './assistant/credentials';
import { openRouterUrl } from './assistant/openrouter';
import { frozenPrefix, PERSONA } from './assistant/prompt';
import { createScriptedProvider, demoScript } from './assistant/scripted';
import { createReminderNotices } from './reminders/notify';
import { createReminders, type Reminders } from './reminders/scheduler';
import { APP_ID, createAutostart } from './shell/autostart';
import { APP_SCHEME, createAppHandler } from './shell/appProtocol';
import { COMPANION_SIZE, createCompanion } from './shell/companion';
import { registerIpc } from './shell/ipc';
import { createKeybinding, systemGsettings } from './shell/keybinding';
import { electronKeyring, ephemeralKeyring } from './shell/keyring';
import { launchAction, parseLaunchIntent, profileDir, type LaunchIntent } from './shell/launch';
import { placeCompanion } from './shell/placement';
import { installSecurity } from './shell/security';
import { createShellSettings } from './shell/settings';
import { createTray, type ShellTray } from './shell/tray';
import { createWorld } from './shell/world';
import { dataHome, databasePath, openDatabase, type Database } from './state/db';
import { createStateHub } from './state/hub';
import { loadCatalog } from './voice/catalog';
import { createVoice, type Voice } from './voice/controller';
import { forkVoiceProcess } from './voice/process';
import { createModelStore } from './voice/store';

// All of this runs before `ready`. Do not `await` here: Electron defers `ready` until an ESM entry
// finishes evaluating, so a top-level `await app.whenReady()` deadlocks (ADR 0001).
app.setName('ORCA');
app.setDesktopName(`${APP_ID}.desktop`);
// Before the lock, which lives in this folder: a source checkout and the installed app are one instance over one database.
const profile = profileDir(app.getPath('appData'), app.commandLine.hasSwitch('user-data-dir'));
if (profile) app.setPath('userData', profile);

// Must be registered before `ready`. `standard` and `secure` give the page a real origin: localStorage, fetch and workers.
protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);
let isCompanion = (_contents: WebContents): boolean => false;
let voiceEnabled = (): boolean => false;
installSecurity({ isCompanion: (contents) => isCompanion(contents), voiceEnabled: () => voiceEnabled() });

const SPEECH_THREADS = 2;

const resources = app.getAppPath(); // the repo in development, app.asar when packaged
const launch: LaunchIntent = parseLaunchIntent(process.argv);

/** The app keeps working without its file (unwritable home, damaged file), but nothing it does this session is kept. */
function openStateDatabase(): Database {
  const file = databasePath({ env: process.env, homedir: os.homedir() });
  try {
    return openDatabase(file);
  } catch (error) {
    console.error(`[orca] could not open ${file}; this session will not be saved`, error);
    return openDatabase(':memory:');
  }
}

if (!app.requestSingleInstanceLock()) {
  // The running instance gets our argv in `second-instance`. This process has nothing left to do.
  app.quit();
} else {
  // Closing the world window must not end the app: it lives in the tray.
  app.on('window-all-closed', () => undefined);

  void app.whenReady().then(() => {
    protocol.handle(APP_SCHEME, createAppHandler(path.join(resources, 'dist')));
    const db = openStateDatabase();
    // Closed at exit, when no IPC or window event can still write.
    process.on('exit', () => db.close());
    const hub = createStateHub({ kv: db.kv, modules: MODULE_NAMES });
    // The timeline ages on the schedule conversations use (now, hourly and on wake), whether or not recording is on.
    hub.prune();
    const pruning = setInterval(() => hub.prune(), PRUNE_EVERY_MS);
    const settings = createShellSettings(db.kv);
    const context = createContext({
      kv: db.kv,
      publish: (key, value) => hub.publish(key, value),
      say: (text) => hub.broadcast(IPC.say, { text }),
      changed: () => {
        tray?.refresh();
        voice?.contextPaused(context.paused('context'));
        appCategory.sync();
        vscodeShare.sync();
      },
      recording: (on) => hub.setRecording(on),
      memoryPaused: endConversation,
    });

    let extensions: ExtensionStatus = NO_EXTENSIONS;
    const publishExtensions = (patch: Partial<ExtensionStatus>) => {
      extensions = { ...extensions, ...patch };
      hub.publish(EXTENSIONS_KEY, JSON.stringify(extensions));
    };
    publishExtensions({});

    // Level 2: text VS Code hands over waits in the chat until the person presses Send. The socket exists only while its switch is on.
    const vscodeShare = createVscodeShare({
      dir: shareDir(process.env, process.getuid?.() ?? 0),
      listening: () => context.privacy().vscode,
      paused: () => context.paused('context'),
      changed: (pending) => hub.broadcast(IPC.shareChanged, pending),
      received: (share) => {
        context.recordShare(share.lines);
        companion.setShown(true);
      },
      state: (vscode) => publishExtensions({ vscode }),
    });

    // Level 1: the one word from the GNOME extension, read only while its switch is on and context is not paused.
    const appCategory = createAppCategory({
      watch: systemWatch(process.env),
      wanted: () => context.privacy().appCategory && !context.paused('context'),
      state: (appCategory) => publishExtensions({ appCategory }),
      held: (word) => context.recordApp(word),
      // The e2e cannot wait a minute for a category to hold.
      holdMs: parseHoldMs(process.env['ORCA_E2E_APP_HOLD_MS']),
    });

    const windows = {
      preloadPath: path.join(resources, 'desktop/out/preload.cjs'),
      iconPath: path.join(resources, 'desktop/assets/orca.png'),
      visible: process.env['ORCA_E2E_HIDE_WINDOWS'] !== '1',
    };
    const world = createWorld(windows);
    const openWorld = () => world.show();
    let tray: ShellTray | undefined;
    let voice: Voice | undefined;
    const displays = () => ({ workAreas: screen.getAllDisplays().map((d) => d.workArea), primary: screen.getPrimaryDisplay().workArea });
    const companion = createCompanion({
      ...windows,
      settings,
      place: () => placeCompanion(settings.companionPosition(), COMPANION_SIZE, displays().workAreas, displays().primary),
      displays,
      onChange: () => {
        tray?.refresh();
        publishCompanion();
        voice?.companionShown(companion.isShown());
      },
      onAway: () => voice?.companionAway(),
    });
    // The world hides its own corner avatar while she is on the desktop, so every window needs this from its first snapshot.
    function publishCompanion() {
      hub.publish(COMPANION_SHOWN_KEY, String(companion.isShown()));
    }
    publishCompanion();

    const memory = createMemory({
      table: db.memories,
      paused: () => context.paused('memory'),
      guessMood: () => context.privacy().guessMood,
      changed: (list) => hub.broadcast(IPC.memoryChanged, list),
      withdrawn: endConversation,
    });

    const reminders: Reminders = createReminders({
      table: db.reminders,
      fire: createReminderNotices({
        iconPath: windows.iconPath,
        announce: (title, body) => hub.announce('reminder', title, body),
        snooze: (id) => reminders.snooze(id),
        done: (id) => reminders.done(id),
        open: () => world.show('/inbox'),
      }),
      changed: (pending) => hub.broadcast(IPC.remindersChanged, pending),
    });

    // A focus session you started, and her gentle lines for it. Only the session and the clock are read: no activity.
    const focus = createFocus({
      kv: db.kv,
      publish: (key, value) => hub.publish(key, value),
      say: (text) => hub.broadcast(IPC.say, { text }),
      record: (value, source) => context.recordFocus(value, source),
      changed: () => {
        tray?.refresh();
        focusScheduler.arm();
      },
      // The e2e cannot wait an hour: this shortens a minute in focus and check-in timing, and nothing else.
      minuteMs: parseMinuteMs(process.env['ORCA_E2E_FOCUS_MINUTE_MS']),
    });
    const focusScheduler = createFocusScheduler({
      focus,
      fire: createFocusNotices({
        iconPath: windows.iconPath,
        companionShown: companion.isShown,
        respond: (lineId, action, source) => focus.respond(lineId, action, source),
        showCompanion: () => companion.setShown(true),
      }),
      tick: () => tray?.refresh(),
    });

    const keyring = process.env['ORCA_E2E_KEYRING'] === 'ephemeral' ? ephemeralKeyring() : electronKeyring();
    const assistant = createAssistant({
      kv: db.kv,
      conversations: db.conversations,
      prefix: frozenPrefix(PERSONA),
      credentials: createCredentials({ kv: db.kv, keyring, env: process.env, hasProfile: async () => (await loadConfig()) !== null }),
      // The live e2e and the RAM runs: she answers from a script, and nothing goes to Anthropic.
      scripted: process.env['ORCA_E2E_ASSISTANT'] === 'scripted' ? createScriptedProvider(demoScript(Date.now), { wordMs: 60 }) : null,
      openRouter: { key: savedSecret(db.kv, keyring, OPENROUTER_KEY), baseUrl: openRouterUrl(process.env) },
      reminders,
      openWorld: (route) => world.show(route),
      context,
      appCategory,
      share: vscodeShare,
      focus,
      memory,
      wardrobeItems: getItems(),
      update: (key, value) => hub.update(key, value),
      celebrate: () => hub.raise({ type: 'task.completed' }),
      emit: (event) => {
        hub.broadcast(IPC.chatEvent, event);
        voice?.chat(event);
      },
    });
    void assistant.start();
    // What the person took back must not be sent again, and every request resends the whole conversation.
    function endConversation() {
      assistant.engine.newChat().catch((error: unknown) => console.error('[orca] the conversation could not be ended', error));
    }

    const scripted = process.env['ORCA_E2E_VOICE'] === 'scripted';
    const { catalog, allowUnverified } = loadCatalog(process.env, (file) => readFileSync(file, 'utf8'));
    voice = createVoice({
      store: createModelStore({ root: path.join(dataHome({ env: process.env, homedir: os.homedir() }), 'orca', 'voice'), catalog, fetch, allowUnverified }),
      spawn: forkVoiceProcess(path.join(resources, 'desktop/out/voice.js'), process.env),
      engine: scripted ? { kind: 'scripted', transcripts: ['What should I wear today?'] } : { kind: 'sherpa', threads: SPEECH_THREADS },
      chat: { send: (text, mode) => assistant.send(text, mode), stop: () => assistant.engine.stop() },
      companion: { speech: (speech) => companion.send(IPC.voiceSpeech, speech), shown: companion.isShown },
      contextPaused: () => context.paused('context'),
      level: (level) => hub.broadcast(IPC.voiceLevelChanged, level),
      settings: {
        enabled: settings.voiceEnabled,
        setEnabled: settings.setVoiceEnabled,
        rate: settings.voiceRate,
        setRate: settings.setVoiceRate,
        interrupt: settings.voiceInterrupt,
        setInterrupt: settings.setVoiceInterrupt,
        wake: settings.voiceWake,
        setWake: settings.setVoiceWake,
        wakePaused: settings.voiceWakePaused,
        setWakePaused: settings.setVoiceWakePaused,
        input: settings.voiceInput,
        setInput: settings.setVoiceInput,
      },
      broadcast: (status) => hub.broadcast(IPC.voiceChanged, status),
    });
    isCompanion = companion.owns;
    voiceEnabled = voice.enabled;
    void voice.start();

    const keybinding = createKeybinding({
      gsettings: systemGsettings(process.env),
      execPath: process.execPath,
      isPackaged: app.isPackaged,
      onChange: () => tray?.refresh(),
    });

    let greetPending = false;
    registerIpc({
      hub,
      reminders,
      keybinding,
      assistant,
      companion,
      voice,
      context,
      focus,
      memory,
      share: vscodeShare,
      openWorld,
      startupGreeting: (sender) => {
        const greet = greetPending && companion.owns(sender);
        if (greet) greetPending = false;
        return greet;
      },
    });

    const autostart = createAutostart({ env: process.env, homedir: os.homedir(), execPath: process.execPath, isPackaged: app.isPackaged });
    tray = createTray({
      iconPath: path.join(resources, 'desktop/assets/tray.png'),
      openWorld,
      quit: () => app.quit(),
      autostart,
      companion: { get: companion.isShown, set: companion.setShown },
      greetAtStartup: { get: settings.greetAtStartup, set: settings.setGreetAtStartup },
      shortcut: {
        available: app.isPackaged,
        isSet: keybinding.isSet,
        setUp: () => world.show('/shortcut'),
        remove: () => void keybinding.remove(),
      },
      mode: { get: () => context.mode().mode, set: (mode) => void context.setMode(mode, 'tray') },
      privacy: {
        modesOn: () => context.privacy().modes,
        pauses: () =>
          PAUSE_SCOPES.flatMap((scope) => {
            const pause = context.privacy()[PAUSE_FIELDS[scope]];
            return pause !== null && context.paused(scope) ? [{ label: `${PAUSE_NAMES[scope]} paused ${describePause(pause, Date.now())}`, resume: () => context.resume(scope) }] : [];
          }),
        openPanel: () => world.show('/privacy'),
      },
      focus: {
        state: focus.state,
        start: (minutes) => focus.start(minutes, 'tray'),
        end: () => focus.end('tray'),
        openSettings: () => world.show('/focus'),
      },
      voice: {
        status: () => voice.status(),
        openSettings: () => world.show('/voice'),
        startListening: () => {
          companion.setShown(true);
          voice.listen('companion');
        },
        cancel: () => voice.cancel(),
        pauseWake: (paused) => voice.pauseWake(paused),
        turnOffWake: () => voice.setWake(false),
        turnOffInterrupt: () => voice.setInterrupt(false),
      },
    });
    voice.onChange(() => tray?.refresh());
    context.start();
    appCategory.sync();
    vscodeShare.sync();
    // Learns whether ORCA's shortcut is already set up, so the tray can offer to remove it. Only reads.
    void keybinding.status();

    // At startup, including autostart's --hidden: she appears if she was visible last time, or if this launch summoned her.
    const action = launchAction(launch);
    if (settings.companionVisible() || action === 'toggle') {
      greetPending = settings.greetAtStartup();
      companion.setShown(true);
    }
    if (action === 'world') world.show();

    // Timers stop counting during suspend, so reminders, pauses and focus lines re-check the wall clock when the machine wakes, and retention with them.
    const recheck = () => {
      reminders.check();
      context.check();
      focusScheduler.check();
    };
    powerMonitor.on('resume', recheck);
    powerMonitor.on('unlock-screen', recheck);
    powerMonitor.on('resume', () => {
      assistant.prune();
      hub.prune();
    });
    app.on('before-quit', () => {
      clearInterval(pruning);
      assistant.stop();
      context.stop();
      appCategory.stop();
      vscodeShare.stop();
      focusScheduler.stop();
      voice.stop();
    });
    // Fires what came due while ORCA was not running, then keeps watch with every window closed.
    reminders.start();
    focusScheduler.start();

    app.on('second-instance', (_event, argv) => {
      const next = launchAction(parseLaunchIntent(argv));
      if (next === 'world') world.show();
      else if (next === 'toggle') companion.toggle();
    });
  });
}
