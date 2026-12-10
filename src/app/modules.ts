import type { ModuleNames } from '../activity/labels';

export interface OrcaModule {
  readonly id: string;
  readonly label: string;
  readonly path: string;
  readonly icon: string;
}

/** Add an entry here (and a route in App.tsx) to plug a new module into ORCA and your twin. */
export const MODULES: readonly OrcaModule[] = [
  { id: 'me', label: 'Me', path: '/', icon: '🌸' },
  { id: 'diary', label: 'Diary', path: '/diary', icon: '📖' },
  { id: 'dreams', label: 'Dreams', path: '/dreams', icon: '🌠' },
  { id: 'inbox', label: 'Inbox', path: '/inbox', icon: '💌' },
  // Shown in the nav as "{twin name}'s world"; the timeline only ever says "your twin's world".
  { id: 'muse', label: 'Your twin’s world', path: '/muse', icon: '✦' },
];

export const MODULE_NAMES: ModuleNames = Object.fromEntries(MODULES.map((m) => [m.id, m.label]));

export function moduleForPath(pathname: string): OrcaModule | undefined {
  return [...MODULES].sort((a, b) => b.path.length - a.path.length).find((m) => (m.path === '/' ? pathname === '/' : pathname.startsWith(m.path)));
}
