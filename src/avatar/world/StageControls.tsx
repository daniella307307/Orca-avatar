import { CAMERA_PRESET_IDS, CAMERA_PRESETS, useCameraDirector } from './camera';
import s from './StageControls.module.css';

/** On-screen camera controls: preset views, zoom and rotate. Every one is a labelled, keyboard-reachable button. */
export function CameraBar() {
  const preset = useCameraDirector((c) => c.preset);
  const setPreset = useCameraDirector((c) => c.setPreset);
  const nudge = useCameraDirector((c) => c.nudge);
  return (
    <div className={s.bar} role="toolbar" aria-label="Camera views">
      <div className={s.group} role="group" aria-label="Camera angle">
        {CAMERA_PRESET_IDS.map((id) => (
          <button key={id} type="button" className={s.btn} aria-pressed={preset === id} onClick={() => setPreset(id)}>
            {CAMERA_PRESETS[id].label}
          </button>
        ))}
      </div>
      <div className={s.group} role="group" aria-label="Move the camera">
        <button type="button" className={s.icon} aria-label="Rotate left" onClick={() => nudge('rotate', -25)}>
          ⟲
        </button>
        <button type="button" className={s.icon} aria-label="Rotate right" onClick={() => nudge('rotate', 25)}>
          ⟳
        </button>
        <button type="button" className={s.icon} aria-label="Zoom out" onClick={() => nudge('zoom', -0.9)}>
          −
        </button>
        <button type="button" className={s.icon} aria-label="Zoom in" onClick={() => nudge('zoom', 0.9)}>
          +
        </button>
      </div>
    </div>
  );
}
