import { useMemo, useState } from 'react';
import { floorTransitions } from '../../core/floorTransitions';
import { patternWarnings } from '../../core/patterns';
import { centroid, polygonArea } from '../../core/polygon';
import { formatNumber } from '../../core/units';
import type { AreaElement } from '../../model/types';
import { findMaterial, useMaterialStore } from '../../store/materialStore';
import { useStatusStore } from '../../store/projectActions';
import { useProjectStore } from '../../store/projectStore';
import { useActiveFloor } from '../../store/selectors';
import { useUiStore } from '../../store/uiStore';
import { Dialog } from '../Dialog';

type Start = 'continue' | 'center' | 'corner';

/**
 * Een vloer toepassen op één ruimte, meerdere ruimtes of de hele verdieping. Alle gekozen
 * ruimtes krijgen dezelfde legrichting en hetzelfde startpunt; omdat vloer-UV's in
 * wereldcoördinaten staan, loopt het patroon naadloos door van de ene ruimte naar de andere
 * en wordt het bij muren afgesneden.
 */
export function ApplyFloorDialog() {
  const id = useMaterialStore((s) => s.applyFloorId);
  return id ? <Apply materialId={id} /> : null;
}

function Apply({ materialId }: { materialId: string }) {
  const close = () => useMaterialStore.getState().setApplyFloor(null);
  const material = findMaterial(materialId) ?? useProjectStore.getState().project.materials.find((m) => m.id === materialId);
  const floor = useActiveFloor();
  const elements = useProjectStore((s) => s.project.elements);
  const transitionsOn = useProjectStore((s) => s.project.settings.transitionProfiles === true);
  const areas = useMemo(() => elements.filter((e): e is AreaElement => e.type === 'area' && e.floorId === floor.id), [elements, floor.id]);
  const selectedId = useUiStore((s) => s.selectedId);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(areas.some((a) => a.id === selectedId) ? [selectedId!] : []));
  const [angleDeg, setAngleDeg] = useState(0);
  const [start, setStart] = useState<Start>('continue');
  const [startArea, setStartArea] = useState<string>(() => (areas.some((a) => a.id === selectedId) ? selectedId! : areas[0]?.id ?? ''));
  const [transitions, setTransitions] = useState(transitionsOn);

  if (!material) return null;
  const all = areas.length > 0 && areas.every((a) => chosen.has(a.id));
  const toggle = (aid: string) =>
    setChosen((s) => {
      const n = new Set(s);
      if (n.has(aid)) n.delete(aid);
      else n.add(aid);
      return n;
    });
  const total = areas.filter((a) => chosen.has(a.id)).reduce((t, a) => t + polygonArea(a.points), 0);
  const warnings = material.layout ? patternWarnings(material.layout) : [];

  // Startpunt: een hoek van een plank of tegel valt op dit punt (wereld x, z → oppervlak (x, −z)).
  const ref = areas.find((a) => a.id === startArea);
  const startPoint = (() => {
    if (!ref || start === 'continue') return { x: 0, z: 0 };
    if (start === 'center') return centroid(ref.points);
    const minX = Math.min(...ref.points.map((p) => p.x));
    const maxZ = Math.max(...ref.points.map((p) => p.z));
    return { x: minX, z: maxZ };
  })();

  // Waar komen na toepassen verschillende vloeren samen bij een deur?
  const after = elements.map((e) => (e.type === 'area' && chosen.has(e.id) ? { ...e, finish: { ...e.finish, materialId } } : e));
  const nTransitions = floorTransitions(after, floor.id).length;

  const apply = () => {
    const ids = areas.filter((a) => chosen.has(a.id)).map((a) => a.id);
    if (!ids.length) return;
    useProjectStore.getState().applyFloorMany(ids, material, { offsetU: startPoint.x, offsetV: -startPoint.z, rotation: (angleDeg * Math.PI) / 180 }, transitions);
    useStatusStore.getState().setMessage(`“${material.name}” gelegd in ${ids.length} ${ids.length === 1 ? 'ruimte' : 'ruimtes'} (${formatNumber(total, 1)} m²), doorlopend patroon.`);
    close();
  };

  return (
    <Dialog
      title={`${material.name} toepassen`}
      onClose={close}
      footer={
        <>
          <span className="muted">{chosen.size ? `${chosen.size} ${chosen.size === 1 ? 'ruimte' : 'ruimtes'} · ${formatNumber(total, 1)} m²` : 'Kies minstens één ruimte'}</span>
          <span className="spacer" />
          <button type="button" className="btn" onClick={close}>
            Annuleren
          </button>
          <button type="button" className="btn primary" disabled={!chosen.size} onClick={apply}>
            Vloer leggen
          </button>
        </>
      }
    >
      <div className="apply-floor">
        {!areas.length && <p className="warn-note">Er zijn nog geen ruimtes op deze verdieping. Teken eerst een ruimte of detecteer ruimtes.</p>}
        {areas.length > 0 && (
          <>
            <h4>Ruimtes op {floor.name}</h4>
            <label className="check">
              <input type="checkbox" checked={all} onChange={(e) => setChosen(new Set(e.target.checked ? areas.map((a) => a.id) : []))} aria-label="Hele verdieping" /> <strong>Hele verdieping</strong>
            </label>
            <div className="area-list">
              {areas.map((a) => (
                <label key={a.id} className="check">
                  <input type="checkbox" checked={chosen.has(a.id)} onChange={() => toggle(a.id)} aria-label={a.name} /> {a.name} <span className="muted">{formatNumber(polygonArea(a.points), 1)} m²</span>
                </label>
              ))}
            </div>
            <h4>Legrichting en startpunt</h4>
            <div className="field-row">
              <label>Richting</label>
              <div className="seg">
                {[0, 90, 45, -45].map((d) => (
                  <button key={d} type="button" className={angleDeg === d ? 'on' : ''} onClick={() => setAngleDeg(d)}>
                    {d}°
                  </button>
                ))}
              </div>
              <input type="number" step={1} value={angleDeg} onChange={(e) => setAngleDeg(Number(e.target.value) || 0)} aria-label="Legrichting in graden" style={{ width: 70 }} />
            </div>
            <div className="field-row">
              <label>Startpunt</label>
              <select value={start} onChange={(e) => setStart(e.target.value as Start)} aria-label="Startpunt">
                <option value="continue">Doorlopend vanaf het nulpunt van de plattegrond</option>
                <option value="center">Midden van een ruimte</option>
                <option value="corner">Linkerbovenhoek van een ruimte</option>
              </select>
            </div>
            {start !== 'continue' && (
              <div className="field-row">
                <label>Ruimte</label>
                <select value={startArea} onChange={(e) => setStartArea(e.target.value)} aria-label="Ruimte voor het startpunt">
                  {areas.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </div>
            )}
            <p className="muted small">Alle gekozen ruimtes gebruiken dezelfde richting en hetzelfde startpunt: het patroon loopt door onder deuren en doorgangen en wordt bij muren afgesneden.</p>
            <h4>Overgangen</h4>
            <label className="check">
              <input type="checkbox" checked={transitions} onChange={(e) => setTransitions(e.target.checked)} /> Overgangsprofiel tonen in deuren tussen verschillende vloeren
            </label>
            <p className="muted small">{nTransitions ? `Na toepassen komen bij ${nTransitions} ${nTransitions === 1 ? 'deur' : 'deuren'} twee verschillende vloeren samen.` : 'Na toepassen komen nergens twee verschillende vloeren samen in een deur.'}</p>
            {warnings.map((w) => (
              <p key={w} className="warn-note small">{w}</p>
            ))}
          </>
        )}
      </div>
    </Dialog>
  );
}
