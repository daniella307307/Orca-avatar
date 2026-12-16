import { describe, expect, it } from 'vitest';
import { MODE_LABELS } from '../../context/model';
import { STATE_LABELS } from './states';

describe('her state labels', () => {
  it('never read like a mode you choose, since the activity panel shows her state next to your mode', () => {
    const modes = Object.values(MODE_LABELS).map((label) => label.toLowerCase());
    for (const label of Object.values(STATE_LABELS)) expect(modes).not.toContain(label.toLowerCase());
  });
});
