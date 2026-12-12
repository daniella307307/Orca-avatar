// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAppHandler, mimeFor, resolveAppPath } from './appProtocol';
import { CONTENT_SECURITY_POLICY } from './csp';

let sandbox: string;
let dist: string;
let realFile: (rel: string) => string;

beforeAll(() => {
  sandbox = mkdtempSync(path.join(os.tmpdir(), 'orca-app-proto-'));
  dist = path.join(sandbox, 'dist');
  mkdirSync(path.join(dist, 'assets'), { recursive: true });
  mkdirSync(path.join(dist, 'docs'), { recursive: true });
  writeFileSync(path.join(dist, 'index.html'), '<!doctype html>root');
  writeFileSync(path.join(dist, 'docs', 'index.html'), 'docs index');
  writeFileSync(path.join(dist, 'assets', 'app.js'), 'console.log(1)');
  writeFileSync(path.join(dist, 'assets', 'muse.vrm'), 'vrm');
  writeFileSync(path.join(dist, 'file with space.txt'), 'spaced');
  writeFileSync(path.join(sandbox, 'secret.txt'), 'top secret');
  symlinkSync(path.join(sandbox, 'secret.txt'), path.join(dist, 'leak.txt'));
  symlinkSync(sandbox, path.join(dist, 'outside'));
  symlinkSync(path.join(dist, 'assets', 'app.js'), path.join(dist, 'inside-link.js'));
  realFile = (rel) => path.join(dist, rel);
});
afterAll(() => rmSync(sandbox, { recursive: true, force: true }));

const file = async (pathname: string) => {
  const r = await resolveAppPath(dist, pathname);
  if (r.kind !== 'file') throw new Error(`expected a file for ${pathname}, got ${r.kind}`);
  return r;
};

describe('resolveAppPath', () => {
  it('serves real files with their MIME type', async () => {
    expect(await file('/assets/app.js')).toMatchObject({ mime: 'text/javascript; charset=utf-8' });
    expect(await file('/assets/muse.vrm')).toMatchObject({ mime: 'model/gltf-binary' });
    expect((await file('/file%20with%20space.txt')).mime).toBe('text/plain; charset=utf-8');
  });

  it('serves index.html for the root and for a directory index', async () => {
    expect((await file('/')).file).toMatch(/dist\/index\.html$/);
    expect((await file('/docs/')).file).toMatch(/dist\/docs\/index\.html$/);
  });

  it('falls back to index.html for client routes, but 404s a missing asset', async () => {
    expect((await file('/muse')).file).toMatch(/dist\/index\.html$/);
    expect((await file('/diary/2026/entry')).file).toMatch(/dist\/index\.html$/);
    expect(await resolveAppPath(dist, '/assets/missing.js')).toEqual({ kind: 'not-found' });
    expect(await resolveAppPath(dist, '/missing.wasm')).toEqual({ kind: 'not-found' });
  });

  it.each([
    ['dot-dot segment', '/../secret.txt'],
    ['nested dot-dot', '/assets/../../secret.txt'],
    ['encoded dot-dot', '/%2e%2e/secret.txt'],
    ['mixed-case encoding', '/%2E%2e/secret.txt'],
    ['encoded slash then dot-dot', '/assets/%2e%2e%2f%2e%2e/secret.txt'],
    ['encoded backslash', '/..%5csecret.txt'],
    ['NUL byte', '/assets/app.js%00.png'],
    ['malformed escape', '/%E0%A4%A'],
  ])('refuses %s', async (_name, pathname) => {
    expect(await resolveAppPath(dist, pathname)).toEqual({ kind: 'forbidden' });
  });

  it('keeps absolute-looking paths inside the root', async () => {
    const r = await resolveAppPath(dist, '//etc/passwd');
    // Not an escape: it is treated as the relative path etc/passwd, which does not exist, so it routes to the SPA.
    expect(r.kind === 'file' && r.file.startsWith(realFile(''))).toBe(true);
    expect(r.kind === 'file' && r.file.endsWith('index.html')).toBe(true);
  });

  it('refuses symlinks that lead out of dist, and allows ones that stay inside', async () => {
    expect(await resolveAppPath(dist, '/leak.txt')).toEqual({ kind: 'forbidden' });
    expect(await resolveAppPath(dist, '/outside/secret.txt')).toEqual({ kind: 'forbidden' });
    expect((await file('/inside-link.js')).mime).toBe('text/javascript; charset=utf-8');
  });

  it('knows the types the app ships and defaults to octet-stream', () => {
    expect(mimeFor('a.WASM')).toBe('application/wasm');
    expect(mimeFor('a.woff2')).toBe('font/woff2');
    expect(mimeFor('a.unknown')).toBe('application/octet-stream');
  });
});

describe('createAppHandler', () => {
  const handler = () => createAppHandler(dist);
  const get = (url: string) => handler()(new Request(url));

  it('answers with body, content type, CSP and nosniff', async () => {
    const res = await get('app://orca/assets/app.js');
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('console.log(1)');
    expect(res.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(res.headers.get('content-security-policy')).toBe(CONTENT_SECURITY_POLICY);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('returns 403, 404 and the SPA shell where the resolver says so', async () => {
    // The URL parser already folds literal and %2e dot segments; an encoded slash survives it and reaches our guard.
    expect((await get('app://orca/assets/%2e%2e%2f%2e%2e/secret.txt')).status).toBe(403);
    expect((await get('app://orca/%2e%2e/secret.txt')).status).not.toBe(200);
    expect((await get('app://orca/assets/gone.js')).status).toBe(404);
    const spa = await get('app://orca/muse');
    expect(spa.status).toBe(200);
    expect(await spa.text()).toContain('root');
  });

  it('refuses another host', async () => {
    expect((await get('app://evil/index.html')).status).toBe(404);
  });
});
