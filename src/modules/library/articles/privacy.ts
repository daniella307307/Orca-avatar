import type { Article } from './index';

export default {
  slug: 'privacy',
  title: 'Privacy by design',
  summary: 'Where your data lives and what the avatar can know.',
  minutes: 2,
  body: [
    'Activity events carry categories only: which module you opened, that a form was focused, that a task was completed. They never carry titles, record contents, names or identifiers.',
    'The activity timeline therefore only ever shows generic labels such as “Visited Tasks” or “Completed a task”.',
    'History is kept for fourteen days on this device and can be cleared from the Muse activity panel at any time.',
    'Time per module counts only while that module is on screen and you are active, so idle or background time is never attributed to you.',
  ],
} satisfies Article;
