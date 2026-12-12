// Measure 4: Tray + context menu, verified over D-Bus (StatusNotifierWatcher, StatusNotifierItem, dbusmenu).
import { Menu, Tray, nativeImage } from 'electron';
import path from 'node:path';
import { here, report, sh, sleep, sw } from '../lib.mjs';

const watcher = ['--session', '--dest', 'org.kde.StatusNotifierWatcher', '--object-path', '/StatusNotifierWatcher'];
const items = () => sh('gdbus', ['call', ...watcher, '--method', 'org.freedesktop.DBus.Properties.Get', 'org.kde.StatusNotifierWatcher', 'RegisteredStatusNotifierItems']);

export async function run() {
  const beforeText = items();
  report('watcher-before', { items: await beforeText });
  const clicks = [];
  const tray = new Tray(nativeImage.createFromPath(path.join(here, 'assets/tray.png')));
  tray.setToolTip('ORCA spike');
  const click = (label) => () => { clicks.push(label); report('menu-click', { label }); };
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show companion', click: click('show') }, { label: 'Open world', click: click('world') }, { type: 'separator' },
    { label: 'Start listening', type: 'checkbox', click: click('listen') }, { label: 'Pause awareness', type: 'checkbox', checked: true, click: click('pause') },
    { label: 'Quit', click: click('quit') },
  ]));
  tray.on('click', () => report('tray-click', {}));
  await sleep(2000);
  const after = await items();
  report('watcher-after', { items: after });
  const list = (t) => [...t.matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((x) => x.includes('@'));
  const before = list(await beforeText);
  const mine = list(after).find((x) => !before.includes(x));
  report('my-item', { entry: mine ?? null });
  if (mine) {
    const [bus, objPath] = mine.split('@');
    const props = await sh('gdbus', ['call', '--session', '--dest', bus, '--object-path', objPath, '--method', 'org.freedesktop.DBus.Properties.GetAll', 'org.kde.StatusNotifierItem']);
    report('item-properties', { bus, objPath, props: props.slice(0, 1500) });
    const menuPath = props.match(/'Menu': <objectpath '([^']+)'>/)?.[1];
    if (menuPath) {
      const layout = await sh('busctl', ['--user', '--', 'call', bus, menuPath, 'com.canonical.dbusmenu', 'GetLayout', 'iias', '0', '-1', '0']);
      report('dbusmenu-layout', { menuPath, labels: [...layout.matchAll(/"label" s "([^"]*)"/g)].map((m) => m[1]), raw: layout.slice(0, 1500) });
      if (!sw('hold')) {
        // Synthetic click on item 1 over D-Bus (what the shell sends when you pick the entry): proves the click handlers are wired.
        report('dbusmenu-event', { reply: await sh('busctl', ['--user', 'call', bus, menuPath, 'com.canonical.dbusmenu', 'Event', 'isvu', '1', 'clicked', 'i', '0', '0']) });
        await sleep(500);
        report('menu-clicks-received', { clicks });
      }
    }
  }
  const hold = Number(sw('hold', 0));
  if (hold) { report('holding', { ms: hold, hint: 'look for the ORCA icon in the top bar, open its menu' }); await sleep(hold); }
  tray.destroy();
  await sleep(800);
  report('watcher-after-destroy', { items: await items() });
}
