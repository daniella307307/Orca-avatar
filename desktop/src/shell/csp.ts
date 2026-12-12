/**
 * Content-Security-Policy for every `app://orca/` response. Each source is here
 * because removing it produced violations while the world rendered (ADR 0001 section 11).
 * `npm run e2e:desktop` fails on any violation, so loosen only with a measured reason.
 */
const directives: Readonly<Record<string, readonly string[]>> = {
  'default-src': ["'none'"],
  'script-src': ["'self'"],
  // The fonts come from Google's hosts (index.html). React sets inline styles through the CSSOM, which a CSP allows.
  'style-src': ["'self'", 'https://fonts.googleapis.com'],
  'font-src': ["'self'", 'https://fonts.gstatic.com'],
  // The VRM loader turns textures into blob: and data: images.
  'img-src': ["'self'", 'data:', 'blob:'],
  // three.js fetches embedded textures from blob: URLs.
  'connect-src': ["'self'", 'blob:'],
  'object-src': ["'none'"],
  'base-uri': ["'none'"],
  'form-action': ["'none'"],
  'frame-ancestors': ["'none'"],
};

export const CONTENT_SECURITY_POLICY: string = Object.entries(directives)
  .map(([name, sources]) => `${name} ${sources.join(' ')}`)
  .join('; ');
