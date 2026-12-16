// ORCA's whole window onto this extension: one bus name, one object, one signal carrying one word.
// It has no GNOME Shell imports, so it can be tried in plain gjs.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const NAME = 'com.orca.app.AppCategory';
const PATH = '/com/orca/app/AppCategory';
const INTERFACE = 'com.orca.app.AppCategory';
const XML = `<node><interface name="${INTERFACE}">
  <method name="Start"><arg type="s" direction="out"/></method>
  <method name="Stop"/>
  <signal name="Changed"><arg type="s"/></signal>
</interface></node>`;

export class AppCategoryService {
  constructor({ start, stop, leaseSeconds = 90 }) {
    this._start = start;
    this._stop = stop;
    this._leaseSeconds = leaseSeconds;
    this._leases = new Map();
    this._word = 'none';
  }

  own() {
    this._owner = Gio.bus_own_name(Gio.BusType.SESSION, NAME, Gio.BusNameOwnerFlags.NONE, (connection) => this._export(connection), null, null);
  }

  emit(word) {
    this._word = word;
    for (const caller of this._leases.keys()) this._connection.emit_signal(caller, PATH, INTERFACE, 'Changed', new GLib.Variant('(s)', [word]));
  }

  destroy() {
    for (const caller of [...this._leases.keys()]) this._end(caller);
    if (this._objectId) this._connection.unregister_object(this._objectId);
    Gio.bus_unown_name(this._owner);
  }

  _export(connection) {
    this._connection = connection;
    const [info] = Gio.DBusNodeInfo.new_for_xml(XML).interfaces;
    this._objectId = connection.register_object(PATH, info, (_c, caller, _path, _iface, method, _params, invocation) => {
      if (method === 'Start') {
        if (this._leases.size === 0) this._word = this._start();
        this._renew(caller);
        invocation.return_value(new GLib.Variant('(s)', [this._word]));
      } else {
        this._end(caller);
        invocation.return_value(null);
      }
    }, null, null);
  }

  _renew(caller) {
    if (this._leases.has(caller)) GLib.source_remove(this._leases.get(caller));
    this._leases.set(caller, GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, this._leaseSeconds, () => {
      this._drop(caller);
      return GLib.SOURCE_REMOVE;
    }));
  }

  _end(caller) {
    if (!this._leases.has(caller)) return;
    GLib.source_remove(this._leases.get(caller));
    this._drop(caller);
  }

  _drop(caller) {
    this._leases.delete(caller);
    if (this._leases.size === 0) this._stop();
  }
}
