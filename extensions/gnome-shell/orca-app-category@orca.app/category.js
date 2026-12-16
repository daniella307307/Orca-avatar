// The only place an app id becomes a word. It sees an app id and the Categories line of its desktop file, and nothing else:
// no window title, no window content. It imports nothing, so a test can load it without GNOME.

export const WORDS = ['code', 'terminal', 'browser', 'documents', 'other', 'none'];

const BY_ID = {
  code: ['code', 'codium', 'vscodium', 'cursor', 'zed', 'sublime', 'vim', 'gvim', 'nvim', 'neovide', 'emacs', 'idea', 'pycharm', 'webstorm', 'clion', 'goland', 'rustrover', 'builder'],
  terminal: ['terminal', 'console', 'konsole', 'kitty', 'alacritty', 'wezterm', 'foot', 'ptyxis', 'tilix', 'xterm', 'ghostty'],
  browser: ['firefox', 'chrome', 'chromium', 'brave', 'epiphany', 'vivaldi', 'opera', 'librewolf', 'edge'],
};

const BY_CATEGORY = [
  ['terminal', ['TerminalEmulator']],
  ['browser', ['WebBrowser']],
  ['code', ['Development', 'IDE']],
  ['documents', ['Office', 'WordProcessor', 'Spreadsheet', 'Presentation', 'Publishing', 'Viewer', 'TextEditor']],
];

/** The word for a focused app, or null when that app is ORCA itself. `categories` is the desktop file's `Categories` value, or ''. */
export function categorize(appId, categories) {
  const id = appId.toLowerCase();
  // ORCA in front of them says nothing about what they were doing, so its own focus changes nothing.
  if (id.startsWith('com.orca.app')) return null;
  const tokens = id.replace(/\.desktop$/, '').split(/[._-]/);
  for (const [word, names] of Object.entries(BY_ID)) {
    if (names.some((name) => tokens.includes(name))) return word;
  }
  const listed = categories.split(';');
  for (const [word, names] of BY_CATEGORY) {
    if (names.some((name) => listed.includes(name))) return word;
  }
  return 'other';
}
