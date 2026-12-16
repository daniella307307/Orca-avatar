import { describe, expect, it } from 'vitest';
import { checkMemoryText } from './memory';

describe('checkMemoryText', () => {
  it.each(['Likes oat milk', 'Studying for a maths exam in January', 'Has a dog called Biscuit', 'Prefers short answers', 'Sounded a bit drained today', 'Studies psychology at university', 'Likes Doctor Who'])('keeps %j', (text) => {
    expect(checkMemoryText(text)).toEqual({ ok: true, text });
  });

  it.each([
    'Has a diagnosis of something',
    'On antidepressants',
    'Sees a therapist on Tuesdays',
    'Struggles with depression',
    'Has diabetes',
    'Is allergic to peanuts',
    'Was prescribed pills',
    'Had a panic attack',
    'Has ADHD',
  ])('refuses the health detail %j', (text) => {
    expect(checkMemoryText(text)).toEqual({ ok: false, error: 'health' });
  });

  it.each([
    'The password is blue-horse',
    'My PIN is 4821',
    'api key sk-ant-abcdef123456',
    'Token: ghp_abcdefghijklmnop',
    '4111 1111 1111 1111',
    '123-45-6789',
    'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY12345',
    'the secret is under the mat',
  ])('refuses the secret %j', (text) => {
    expect(checkMemoryText(text)).toEqual({ ok: false, error: 'secret' });
  });

  it('puts the text on one line', () => {
    expect(checkMemoryText('Likes\ntea\n\nvery much')).toEqual({ ok: true, text: 'Likes tea very much' });
  });
});
