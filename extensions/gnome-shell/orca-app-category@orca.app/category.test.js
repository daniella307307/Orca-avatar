// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { APP_CATEGORIES } from '../../../src/context/model';
import { categorize, WORDS } from './category.js';

describe('categorize', () => {
  it.each([
    ['code.desktop', 'Utility;TextEditor;Development;IDE;', 'code'],
    ['org.gnome.Ptyxis.desktop', 'System;TerminalEmulator;', 'terminal'],
    ['org.gnome.Console.desktop', '', 'terminal'],
    ['firefox.desktop', 'Network;WebBrowser;', 'browser'],
    ['google-chrome.desktop', '', 'browser'],
    ['org.gnome.TextEditor.desktop', 'Utility;TextEditor;', 'documents'],
    ['libreoffice-writer.desktop', 'Office;WordProcessor;', 'documents'],
    ['org.gnome.Evince.desktop', 'Office;Viewer;', 'documents'],
    ['org.gnome.Nautilus.desktop', 'Utility;Core;FileManager;', 'other'],
  ])('%s is %s', (id, categories, word) => {
    expect(categorize(id, categories)).toBe(word);
  });

  it('prefers what the app is called over a broad category, so a terminal that lists Development stays a terminal', () => {
    expect(categorize('org.gnome.Terminal.desktop', 'Development;TerminalEmulator;')).toBe('terminal');
  });

  it('reads an app with no desktop file by its id alone', () => {
    expect(categorize('some-unknown-app', '')).toBe('other');
  });

  it('does not match part of a word', () => {
    expect(categorize('org.example.Footnotes.desktop', '')).toBe('other');
    expect(categorize('org.example.Decoder.desktop', '')).toBe('other');
  });

  it('says nothing about ORCA itself, so chatting with her leaves the last category in place', () => {
    expect(categorize('com.orca.app.desktop', 'Utility;')).toBeNull();
  });

  it('only ever returns one of the six words', () => {
    for (const id of ['code.desktop', 'x', 'org.gnome.Ptyxis.desktop', 'weird;id']) expect(WORDS).toContain(categorize(id, 'Whatever;'));
  });
});

it('knows the same six words ORCA does', () => {
  expect(WORDS).toEqual([...APP_CATEGORIES]);
});

it('gives the review search in the README nothing to find in the code it ships', () => {
  const folder = fileURLToPath(new URL('.', import.meta.url));
  const search = readFileSync(`${folder}README.md`, 'utf8').match(/^ {4}(grep .*)$/m)[1];
  const found = spawnSync('sh', ['-c', search], { cwd: folder, encoding: 'utf8' });
  expect(found.stdout).toBe('');
  expect(found.status).toBe(1);
});
