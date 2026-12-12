import { realpath, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { CONTENT_SECURITY_POLICY } from './csp';

export const APP_SCHEME = 'app';
export const APP_HOST = 'orca';
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;

const MIME_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.vrm': 'model/gltf-binary',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

export const mimeFor = (file: string): string => MIME_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';

export type Resolution =
  | { readonly kind: 'file'; readonly file: string; readonly mime: string }
  | { readonly kind: 'forbidden' }
  | { readonly kind: 'not-found' };

const FORBIDDEN: Resolution = { kind: 'forbidden' };
const NOT_FOUND: Resolution = { kind: 'not-found' };

const isInside = (root: string, file: string): boolean => file === root || file.startsWith(root + path.sep);

/**
 * Maps a URL pathname (as the URL parser left it, still percent-encoded) to a file under `root`.
 * - Anything that could climb out is forbidden: `..` segments (also after decoding), NUL bytes,
 *   malformed escapes, and symlinks whose real path leaves `root`.
 * - A directory serves its index.html.
 * - A missing path with no extension is a client-side route and falls back to index.html.
 *   A missing path with an extension (a stale asset) is a real 404.
 */
export async function resolveAppPath(root: string, pathname: string): Promise<Resolution> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return FORBIDDEN;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return FORBIDDEN;
  const segments = decoded.split('/');
  if (segments.includes('..')) return FORBIDDEN;

  let realRoot: string;
  try {
    realRoot = await realpath(root);
  } catch {
    return NOT_FOUND;
  }
  // `path.join` never treats a leading slash as absolute, so `//etc/passwd` stays under root.
  let candidate = path.join(realRoot, ...segments.filter((s) => s !== '' && s !== '.'));
  if (!isInside(realRoot, candidate)) return FORBIDDEN;

  try {
    const real = await realpath(candidate);
    if (!isInside(realRoot, real)) return FORBIDDEN;
    candidate = real;
    if ((await stat(candidate)).isDirectory()) candidate = path.join(candidate, 'index.html');
    if (!isInside(realRoot, await realpath(candidate))) return FORBIDDEN;
    return { kind: 'file', file: candidate, mime: mimeFor(candidate) };
  } catch {
    if (path.extname(decoded) !== '') return NOT_FOUND;
    const index = path.join(realRoot, 'index.html');
    return { kind: 'file', file: index, mime: mimeFor(index) };
  }
}

const securityHeaders = {
  'content-security-policy': CONTENT_SECURITY_POLICY,
  'x-content-type-options': 'nosniff',
} as const;

/** The protocol handler body, free of Electron so it can be tested with plain `Request`s. */
export function createAppHandler(root: string): (request: Request) => Promise<Response> {
  return async (request) => {
    const url = new URL(request.url);
    if (url.hostname !== APP_HOST) return new Response('not found', { status: 404, headers: securityHeaders });
    const resolution = await resolveAppPath(root, url.pathname);
    if (resolution.kind === 'forbidden') return new Response('forbidden', { status: 403, headers: securityHeaders });
    if (resolution.kind === 'not-found') return new Response('not found', { status: 404, headers: securityHeaders });
    try {
      const body = await readFile(resolution.file);
      return new Response(body, { headers: { ...securityHeaders, 'content-type': resolution.mime } });
    } catch {
      return new Response('not found', { status: 404, headers: securityHeaders });
    }
  };
}
