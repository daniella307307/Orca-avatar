import { describe, expect, it } from 'vitest';
import { MAIN_OWNED_KEYS } from '../platform/contract';
import { EXTENSIONS_KEY, NO_EXTENSIONS, parseExtensionStatus } from './extensions';

describe('the extension status', () => {
  it('is a key only main may write, so a page cannot claim an extension is running', () => {
    expect(MAIN_OWNED_KEYS).toContain(EXTENSIONS_KEY);
  });

  it('reads what main wrote, and anything else as off', () => {
    expect(parseExtensionStatus('{"appCategory":"running","vscode":"listening"}')).toEqual({ appCategory: 'running', vscode: 'listening' });
    expect(parseExtensionStatus('{"appCategory":"missing","vscode":"failed"}')).toEqual({ appCategory: 'missing', vscode: 'failed' });
    for (const raw of [null, '', 'nope', '[]', '{"appCategory":"code"}', '{"vscode":1}']) expect(parseExtensionStatus(raw)).toEqual(NO_EXTENSIONS);
  });
});
