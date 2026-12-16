import Shell from 'gi://Shell';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import { categorize } from './category.js';
import { AppCategoryService } from './service.js';

export default class OrcaAppCategory extends Extension {
  enable() {
    this._tracker = Shell.WindowTracker.get_default();
    this._service = new AppCategoryService({ start: () => this._watch(), stop: () => this._unwatch() });
    this._service.own();
  }

  disable() {
    this._service.destroy();
    this._service = null;
    this._tracker = null;
  }

  // Idle until ORCA calls Start. Only the focused app's id and desktop-file categories are read: never a window title or anything in a window.
  _watch() {
    this._word = 'none';
    this._focusChanged = this._tracker.connect('notify::focus-app', () => this._look());
    this._look();
    return this._word;
  }

  _unwatch() {
    this._tracker.disconnect(this._focusChanged);
  }

  _look() {
    const app = this._tracker.focus_app;
    const word = app ? categorize(app.get_id(), app.get_app_info()?.get_categories() ?? '') : 'none';
    if (word === null || word === this._word) return;
    this._word = word;
    this._service.emit(word);
  }
}
