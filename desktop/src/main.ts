import { loadConfig } from '@anthropic-ai/sdk/lib/credentials';
import { app, powerMonitor, protocol, screen, type WebContents } from 'electron';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MODULE_NAMES } from '../../src/app/modules';
import { COMPANION_SHOWN_KEY, IPC } from '../../src/platform/contract';
import { createAssistant } from './assistant/assistant';
import { createCredentials } from './assistant/credentials';
import { frozenPrefix, PERSONA } from './assistant/prompt';
import { createScriptedProvider, demoScript } from './assistant/scripted';
import { createReminderNotices } from './reminders/notify';
import { createReminders, type Reminders } from './reminders/scheduler';
import { APP_ID, createAutostart } from './shell/autostart';
import { APP_SCHEME, createAppHandler } from './shell/appProtocol';
import { COMPANION_SIZE, createCompanion } from './shell/companion';
import { registerIpc } from './shell/ipc';
import { createKeybinding, systemGsettings } from './shell/keybinding';
import { electronKeyring } from './shell/keyring';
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
    const settings = createShellSettings(db.kv);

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
      },
      onAway: () => voice?.companionAway(),
    });
    // The world hides its own corner avatar while she is on the desktop, so every window needs this from its first snapshot.
    function publishCompanion() {
      hub.publish(COMPANION_SHOWN_KEY, String(companion.isShown()));
    }
    publishCompanion();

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

    const assistant = createAssistant({
      kv: db.kv,
      conversations: db.conversations,
      prefix: frozenPrefix(PERSONA),
      credentials: createCredentials({ kv: db.kv, keyring: electronKeyring(), env: process.env, hasProfile: async () => (await loadConfig()) !== null }),
      // The live e2e and the RAM runs: she answers from a script, and nothing goes to Anthropic.
      scripted: process.env['ORCA_E2E_ASSISTANT'] === 'scripted' ? createScriptedProvider(demoScript(Date.now), { wordMs: 60 }) : null,
      reminders,
      openWorld: (route) => world.show(route),
      update: (key, value) => hub.update(key, value),
      celebrate: () => hub.raise({ type: 'task.completed' }),
      emit: (event) => {
        hub.broadcast(IPC.chatEvent, event);
        voice?.chat(event);
      },
    });
    void assistant.start();

    const scripted = process.env['ORCA_E2E_VOICE'] === 'scripted';
    const { catalog, allowUnverified } = loadCatalog(process.env, (file) => readFileSync(file, 'utf8'));
    voice = createVoice({
      store: createModelStore({ root: path.join(dataHome({ env: process.env, homedir: os.homedir() }), 'orca', 'voice'), catalog, fetch, allowUnverified }),
      spawn: forkVoiceProcess(path.join(resources, 'desktop/out/voice.js'), process.env),
      engine: scripted ? { kind: 'scripted', transcripts: ['What should I wear today?'] } : { kind: 'sherpa', threads: SPEECH_THREADS },
      chat: { send: (text, mode) => assistant.send(text, mode), stop: () => assistant.engine.stop() },
      companion: { speech: (speech) => companion.send(IPC.voiceSpeech, speech) },
      settings: { enabled: settings.voiceEnabled, setEnabled: settings.setVoiceEnabled, rate: settings.voiceRate, setRate: settings.setVoiceRate },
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
      voice: {
        phase: () => voice.status().phase,
        openSettings: () => world.show('/voice'),
        startListening: () => {
          companion.setShown(true);
          voice.listen('companion');
        },
        cancel: () => voice.cancel(),
      },
    });
    voice.onChange(() => tray?.refresh());
    // Learns whether ORCA's shortcut is already set up, so the tray can offer to remove it. Only reads.
    void keybinding.status();

    // At startup, including autostart's --hidden: she appears if she was visible last time, or if this launch summoned her.
    const action = launchAction(launch);
    if (settings.companionVisible() || action === 'toggle') {
      greetPending = settings.greetAtStartup();
      companion.setShown(true);
    }
    if (action === 'world') world.show();

    // Timers stop counting during suspend, so the scheduler re-checks the wall clock when the machine wakes, and retention with it.
    powerMonitor.on('resume', () => reminders.check());
    powerMonitor.on('unlock-screen', () => reminders.check());
    powerMonitor.on('resume', () => assistant.prune());
    app.on('before-quit', () => {
      assistant.stop();
      voice.stop();
    });
    // Fires what came due while ORCA was not running, then keeps watch with every window closed.
    reminders.start();

    app.on('second-instance', (_event, argv) => {
      const next = launchAction(parseLaunchIntent(argv));
      if (next === 'world') world.show();
      else if (next === 'toggle') companion.toggle();
    });
  });
}
