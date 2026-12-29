import { useState } from 'react';
import { calibrateUnderlay } from '../core/underlay';
import { formatLength, parseLength } from '../core/units';
import { distance } from '../core/vec';
import { pointInPolygon } from '../core/polygon';
import { pixelToWorld } from '../core/underlay';
import { useDrawStore } from '../store/drawStore';
import { useStatusStore } from '../store/projectActions';
import { useProjectStore } from '../store/projectStore';
import { useActiveFloor } from '../store/selectors';
import { useUiStore } from '../store/uiStore';
import { Dialog } from './Dialog';

/** Verschijnt na het aanklikken van twee punten met het kalibratiegereedschap. */
export function CalibrationDialog() {
  const points = useDrawStore((s) => s.calibration);
  const tool = useUiStore((s) => s.tool);
  const unit = useProjectStore((s) => s.project.settings.displayUnit);
  const underlays = useProjectStore((s) => s.project.underlays);
  const selectedId = useUiStore((s) => s.selectedId);
  const floor = useActiveFloor();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (tool !== 'calibrate' || points.length < 2) return null;
  const [p1, p2] = points;
  const onFloor = underlays.filter((u) => u.floorId === floor.id && u.visible);
  const contains = (u: (typeof onFloor)[number]) =>
    pointInPolygon(p1, [
      pixelToWorld(u, { x: 0, z: 0 }),
      pixelToWorld(u, { x: u.pixelWidth, z: 0 }),
      pixelToWorld(u, { x: u.pixelWidth, z: u.pixelHeight }),
      pixelToWorld(u, { x: 0, z: u.pixelHeight }),
    ]);
  const target = onFloor.find((u) => u.id === selectedId) ?? onFloor.find(contains) ?? onFloor[0];

  const cancel = () => {
    useDrawStore.getState().reset();
    setText('');
    setError(null);
  };
  const apply = () => {
    const real = parseLength(text, unit);
    if (!target) return setError('Er is geen zichtbare onderlegger op deze verdieping.');
    if (real === null || real <= 0) return setError('Vul een geldige afstand in.');
    const patch = calibrateUnderlay(target, p1, p2, real);
    useProjectStore.getState().updateUnderlay(target.id, patch, 'Onderlegger kalibreren');
    useStatusStore.getState().setMessage(`“${target.name}” is gekalibreerd: ${formatLength(real, unit)} tussen de twee punten.`);
    cancel();
    useUiStore.getState().setTool('select');
    useUiStore.getState().select(target.id);
  };

  return (
    <Dialog
      title="Onderlegger kalibreren"
      onClose={cancel}
      footer={
        <>
          <span />
          <div className="button-row">
            <button type="button" className="btn" onClick={cancel}>Opnieuw kiezen</button>
            <button type="button" className="btn primary" onClick={apply}>Kalibreren</button>
          </div>
        </>
      }
    >
      <div style={{ padding: '6px' }}>
        <p className="muted" style={{ marginTop: 0 }}>
          De twee punten liggen nu {formatLength(distance(p1, p2), unit)} uit elkaar{target ? ` op “${target.name}”` : ''}. Wat is de werkelijke afstand?
        </p>
        <div className="field-row">
          <label>Werkelijke afstand</label>
          <div className="input-wrap">
            <input
              className="input"
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && apply()}
              aria-label="Werkelijke afstand"
              placeholder="bijv. 661,5"
            />
            <span className="suffix">{unit}</span>
          </div>
        </div>
        {error && <div className="dialog-error">{error}</div>}
      </div>
    </Dialog>
  );
}
