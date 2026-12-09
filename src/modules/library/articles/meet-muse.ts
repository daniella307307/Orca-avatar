import type { Article } from './index';

export default {
  slug: 'meet-muse',
  title: 'Meet Scorpio Muse',
  summary: 'Your digital twin: what she reacts to and what she never sees.',
  minutes: 3,
  body: [
    'Muse mirrors your activity, not your feelings. She greets you when you arrive, explores when you change areas, works while you type in a form, reads while a document is open, waits with you while ORCA loads something slow, perks up for notifications and celebrates when you tick off a task.',
    'She never guesses your mood or measures your productivity. Every state maps to one concrete, observable event, and the mapping lives in a single file: src/avatar/engine/mapping.ts.',
    'Tap her to say hi. Collapse her into a small bubble, move her to the other side of the screen, or hide her completely. She steps aside automatically whenever a dialog opens.',
    'Her wardrobe has hairstyles, outfits, shoes, jewelry, accessories, colours, poses and backgrounds. Some pieces unlock through milestones, which reward exploring ORCA and playing with Muse, never the amount of work you do.',
  ],
} satisfies Article;
