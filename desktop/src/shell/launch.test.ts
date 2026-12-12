// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { launchAction, parseLaunchIntent, profileDir } from './launch';

describe('launch arguments', () => {
  it('parses --hidden and --toggle anywhere in argv', () => {
    expect(parseLaunchIntent(['/opt/ORCA/orca', '--ozone-platform=x11', '--hidden'])).toEqual({ hidden: true, toggle: false });
    expect(parseLaunchIntent(['electron', '.', '--toggle'])).toEqual({ hidden: false, toggle: true });
    expect(parseLaunchIntent(['/opt/ORCA/orca'])).toEqual({ hidden: false, toggle: false });
  });

  it('ignores lookalike arguments', () => {
    expect(parseLaunchIntent(['orca', '--hidden-ish', 'toggle', '--toggle=1'])).toEqual({ hidden: false, toggle: false });
  });

  it('opens the world on a plain launch, toggles on --toggle, stays quiet on --hidden', () => {
    expect(launchAction({ hidden: false, toggle: false })).toBe('world');
    expect(launchAction({ hidden: false, toggle: true })).toBe('toggle');
    expect(launchAction({ hidden: true, toggle: false })).toBe('none');
    expect(launchAction({ hidden: true, toggle: true })).toBe('none');
  });

  it('one profile folder, and so one single-instance lock, for a source checkout and the installed app; a given --user-data-dir wins', () => {
    expect(profileDir('/home/me/.config', false)).toBe('/home/me/.config/com.orca.app');
    expect(profileDir('/home/me/.config', true)).toBeNull();
  });
});
