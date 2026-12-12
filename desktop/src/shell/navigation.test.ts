// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { isAppUrl, isExternalHttps } from './navigation';

describe('navigation rules', () => {
  it('recognises only the app origin', () => {
    expect(isAppUrl('app://orca/muse')).toBe(true);
    expect(isAppUrl('app://orca')).toBe(true);
    expect(isAppUrl('app://orca.evil.test/')).toBe(false);
    expect(isAppUrl('https://orca/')).toBe(false);
    expect(isAppUrl('file:///etc/passwd')).toBe(false);
    expect(isAppUrl('not a url')).toBe(false);
  });

  it('opens externally only for https', () => {
    expect(isExternalHttps('https://example.com/a')).toBe(true);
    expect(isExternalHttps('http://example.com')).toBe(false);
    expect(isExternalHttps('javascript:alert(1)')).toBe(false);
    expect(isExternalHttps('file:///etc/passwd')).toBe(false);
    expect(isExternalHttps('')).toBe(false);
  });
});
