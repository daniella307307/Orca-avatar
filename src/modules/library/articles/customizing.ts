import type { Article } from './index';

export default {
  slug: 'customizing',
  title: 'Customizing ORCA',
  summary: 'Add modules, emit activity events and re-skin the app.',
  minutes: 4,
  body: [
    'Add a module: create a route component under src/modules, register it in src/app/modules.ts and add a route in src/app/App.tsx. Navigation, timeline labels and time tracking pick it up automatically.',
    'Feed the avatar: emit an ActivityEvent with activityBus.emit(...). Wrap slow async work in trackRequest(activityBus, promise) and Muse will wait with you. Forms are detected automatically through focus events.',
    'New avatar behaviour: add an event type in src/activity/events.ts. TypeScript will then point you at the two switch statements that must handle it: the avatar mapping and the timeline label.',
    'Re-skin: every colour, radius and layer lives in src/design/tokens.css. Muse has her own token group, prefixed --muse-.',
    'Swap the character: MuseFigure is the only component that knows what she looks like. Replace it with a GLB or VRM loader that reads the same engine store and pose names.',
  ],
} satisfies Article;
