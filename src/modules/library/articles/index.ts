export interface ArticleMeta {
  slug: string;
  title: string;
  summary: string;
  minutes: number;
}

export interface Article extends ArticleMeta {
  body: string[];
}

export const ARTICLES: readonly ArticleMeta[] = [
  { slug: 'welcome', title: 'Welcome to ORCA', summary: 'What ORCA is and how the pieces fit together.', minutes: 2 },
  { slug: 'meet-muse', title: 'Meet Scorpio Muse', summary: 'Your digital twin: what she reacts to and what she never sees.', minutes: 3 },
  { slug: 'customizing', title: 'Customizing ORCA', summary: 'Add modules, emit activity events and re-skin the app.', minutes: 4 },
  { slug: 'privacy', title: 'Privacy by design', summary: 'Where your data lives and what the avatar can know.', minutes: 2 },
];

const LOADERS: Record<string, () => Promise<{ default: Article }>> = {
  welcome: () => import('./welcome'),
  'meet-muse': () => import('./meet-muse'),
  customizing: () => import('./customizing'),
  privacy: () => import('./privacy'),
};

/** Articles load on demand: a real async boundary the avatar shows as "thinking" when slow. */
export function loadArticle(slug: string): Promise<Article> {
  const load = LOADERS[slug];
  return load ? load().then((m) => m.default) : Promise.reject(new Error(`Unknown article: ${slug}`));
}
