import type { ModuleNames } from '../activity/labels';

export interface OrcaModule {
  readonly id: string;
  readonly label: string;
  readonly path: string;
  readonly icon: string;
}

/** Add an entry here (and a route in App.tsx) to plug a new module into ORCA and Muse. */
export const MODULES: readonly OrcaModule[] = [
  { id: 'home', label: 'Home', path: '/', icon: '⌂' },
  { id: 'tasks', label: 'Tasks', path: '/tasks', icon: '✓' },
  { id: 'library', label: 'Library', path: '/library', icon: '❏' },
  { id: 'notifications', label: 'Notifications', path: '/notifications', icon: '◔' },
  { id: 'muse', label: 'Muse', path: '/muse', icon: '✦' },
];

export const MODULE_NAMES: ModuleNames = Object.fromEntries(MODULES.map((m) => [m.id, m.label]));

export function moduleForPath(pathname: string): OrcaModule | undefined {
  return [...MODULES].sort((a, b) => b.path.length - a.path.length).find((m) => (m.path === '/' ? pathname === '/' : pathname.startsWith(m.path)));
}
