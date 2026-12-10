import { SHOW_LABELS } from './runway';
import { isShowRunning, useRunwayShow } from './runwayShow';
import { CAMERA_PRESET_IDS, CAMERA_PRESETS, useCameraDirector } from './camera';
import s from './StageControls.module.css';

/** On-screen camera controls: preset views, zoom and rotate. Every one is a labelled, keyboard-reachable button. */
export function CameraBar({ showsRunway = false }: { showsRunway?: boolean }) {
  const phase = useRunwayShow((r) => r.phase);
  const startShow = useRunwayShow((r) => r.start);
  const running = isShowRunning(phase);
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
      {showsRunway && (
        <div className={s.group} role="group" aria-label="Runway">
          <button type="button" className={`${s.btn} ${s.show}`} disabled={running} onClick={startShow}>
            {running ? 'On the runway' : 'Runway'}
          </button>
          <span className={s.status} role="status">
            {running ? SHOW_LABELS[phase] : ''}
          </span>
        </div>
      )}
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
