import type { Article } from './index';

export default {
  slug: 'welcome',
  title: 'Welcome to ORCA',
  summary: 'What ORCA is and how the pieces fit together.',
  minutes: 2,
  body: [
    'ORCA is a small, modular workspace shell. Each area in the sidebar is a module: Home, Tasks, Library, Notifications and Muse.',
    'Modules are plain React routes registered in src/app/modules.ts. They share one design system (src/design) and one activity bus (src/activity).',
    'Everything you do here stays on this device. There is no server yet: tasks, notifications, preferences and activity history live in your browser storage behind small interfaces that a backend can replace later.',
    'Scorpio Muse, your digital twin, floats in the corner and reacts to what you do. Open the Muse area to dress her, explore her world and see your day at a glance.',
  ],
} satisfies Article;
