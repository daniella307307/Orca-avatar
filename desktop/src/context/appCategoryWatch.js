const { Gio, GLib } = imports.gi;

const NAME = 'com.orca.app.AppCategory';
const PATH = '/com/orca/app/AppCategory';
const renewSeconds = Number(ARGV[0]);

const loop = new GLib.MainLoop(null, false);
let status = 0;
const quit = (code) => {
  status = code;
  loop.quit();
};
const bus = Gio.bus_get_sync(Gio.BusType.SESSION, null);

bus.signal_subscribe(NAME, NAME, 'Changed', PATH, null, Gio.DBusSignalFlags.NONE, (_connection, _sender, _path, _interface, _signal, parameters) => print(parameters.deepUnpack()[0]));

const start = () =>
  bus.call(NAME, PATH, NAME, 'Start', null, new GLib.VariantType('(s)'), Gio.DBusCallFlags.NO_AUTO_START, 5000, null, (_connection, result) => {
    try {
      print(bus.call_finish(result).deepUnpack()[0]);
    } catch {
      quit(1);
    }
  });
start();
GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, renewSeconds, () => {
  start();
  return GLib.SOURCE_CONTINUE;
});

// Main never writes to stdin, so it only closes: when main ends the watch, quits, or dies however it dies.
GLib.io_add_watch(GLib.IOChannel.unix_new(0), GLib.PRIORITY_DEFAULT, GLib.IOCondition.IN | GLib.IOCondition.HUP | GLib.IOCondition.ERR, () => {
  try {
    bus.call_sync(NAME, PATH, NAME, 'Stop', null, null, Gio.DBusCallFlags.NO_AUTO_START, 2000, null);
  } catch {}
  quit(0);
  return GLib.SOURCE_REMOVE;
});

loop.run();
imports.system.exit(status);
