// Measure 2: frameless + transparent companion-style window. Always-on-top, transparency, position, drag region, X11 state.
import { BrowserWindow, screen } from 'electron';
import path from 'node:path';
import { here, report, sh, sleep, sw } from '../lib.mjs';

const xid = (win) => {
  const h = win.getNativeWindowHandle();
  return h.length >= 8 ? Number(h.readBigUInt64LE(0)) : h.readUInt32LE(0);
};

async function x11State(win) {
  const id = '0x' + xid(win).toString(16);
  const list = await sh('xprop', ['-root', '_NET_CLIENT_LIST']);
  const info = await sh('xwininfo', ['-id', id]);
  return {
    nativeHandle: id,
    inXClientList: list.includes(id),
    wmState: await sh('xprop', ['-id', id, '_NET_WM_STATE']),
    windowType: await sh('xprop', ['-id', id, '_NET_WM_WINDOW_TYPE']),
    wmClass: await sh('xprop', ['-id', id, 'WM_CLASS']),
    depth: info.match(/Depth: (\d+)/)?.[1],
    absoluteUpperLeft: [info.match(/Absolute upper-left X:\s+(-?\d+)/)?.[1], info.match(/Absolute upper-left Y:\s+(-?\d+)/)?.[1]],
    size: [info.match(/Width: (\d+)/)?.[1], info.match(/Height: (\d+)/)?.[1]],
  };
}

export async function run() {
  report('displays', screen.getAllDisplays().map((d) => ({ scaleFactor: d.scaleFactor, bounds: d.bounds, size: d.size, workArea: d.workArea })));
  const win = new BrowserWindow({
    width: 240, height: 320, x: 400, y: 300, frame: false, transparent: true, hasShadow: false, resizable: false, skipTaskbar: true, show: false,
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  await win.loadFile(path.join(here, 'window-test.html'));
  win.show();
  await sleep(1500);
  report('constructed', { requested: [400, 300], getPosition: win.getPosition(), getBounds: win.getBounds() });

  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  await sleep(700);
  report('alwaysOnTop', { isAlwaysOnTop: win.isAlwaysOnTop(), isVisibleOnAllWorkspaces: win.isVisibleOnAllWorkspaces() });

  const x = await x11State(win);
  report('x11-introspection', x);

  win.setPosition(700, 150);
  await sleep(800);
  const afterMove = { requested: [700, 150], getPosition: win.getPosition(), x11: (await x11State(win)).absoluteUpperLeft };
  report('setPosition', afterMove);

  // Transparency: alpha channel of the composited frame (inside Chromium) for a corner that must be empty.
  const img = await win.webContents.capturePage();
  const b = img.toBitmap();
  const px = (xx, yy) => { const i = (yy * img.getSize().width + xx) * 4; return [b[i + 2], b[i + 1], b[i], b[i + 3]]; };
  report('transparency-capture', { cornerRGBA: px(2, 2), blobRGBA: px(120, 200), note: 'corner alpha 0 means Chromium composites with an alpha channel; X11 depth 32 shows the window got an ARGB visual' });

  report('shell-introspect', await sh('gdbus', ['call', '--session', '--dest', 'org.gnome.Shell', '--object-path', '/org/gnome/Shell/Introspect', '--method', 'org.gnome.Shell.Introspect.GetWindows']));

  const hold = Number(sw('hold', 0));
  if (hold) {
    report('holding', { ms: hold, hint: 'window is visible at the bottom-left area; drag the purple bar to test -webkit-app-region' });
    let moves = 0;
    win.on('moved', () => report('moved-event', { pos: win.getPosition(), n: ++moves }));
    win.on('move', () => {});
    await sleep(hold);
    report('position-after-hold', { getPosition: win.getPosition(), moves });
  }
  win.destroy();
}
