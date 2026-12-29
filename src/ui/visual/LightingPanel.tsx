import { useMemo } from 'react';
import { Compass, Lightbulb, Plus, Sun } from 'lucide-react';
import { daylightFactor } from '../../core/daylight';
import { centroid } from '../../core/polygon';
import { createId } from '../../core/ids';
import { kelvinToHex } from '../../core/lightColor';
import { sunPosition } from '../../core/sun';
import { LIGHT_KINDS, defaultLightSpec, lightKindInfo, type LightKind } from '../../model/lighting';
import { useProjectStore } from '../../store/projectStore';
import { useActiveFloor } from '../../store/selectors';
import { useUiStore } from '../../store/uiStore';
import { PERF_SETTINGS, useVisualStore, type PerfLevel } from '../../store/visualStore';
import { getViewportApi } from '../../viewport/viewportApi';
import { InfoTip } from '../InfoTip';

const fmt = (n: number, d = 1) => n.toFixed(d).replace('.', ',');

function minutesToTime(m: number) {
  const h = Math.floor(m / 60);
  return `${String(h).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Verlichting: daglicht (oriëntatie, datum, tijd, hemel) en kunstlicht. */
export function LightingPanel() {
  const sun = useProjectStore((s) => s.project.sun);
  const setSun = useProjectStore((s) => s.setSun);
  const lights = useProjectStore((s) => s.project.lights);
  const elements = useProjectStore((s) => s.project.elements);
  const floor = useActiveFloor();
  const selectedId = useUiStore((s) => s.selectedId);
  const quality = useVisualStore((s) => s.quality);
  const exposure = useVisualStore((s) => s.exposure);
  const pos = useMemo(() => sunPosition(sun.date, sun.time, sun.latitude, sun.longitude), [sun.date, sun.time, sun.latitude, sun.longitude]);
  const [hh, mm] = sun.time.split(':').map(Number);
  const minutes = hh * 60 + mm;
  const onFloor = lights.filter((l) => l.floorId === floor.id || l.furnitureId);

  const addLight = (kind: LightKind) => {
    // In het midden van de geselecteerde ruimte, anders midden van het beeld of van de verdieping.
    const area = elements.find((e) => e.id === selectedId && e.type === 'area');
    let at = { x: 0, z: 0 };
    if (area && area.type === 'area') at = centroid(area.points);
    else {
      const pose = getViewportApi()?.screenToFloor(window.innerWidth / 2, window.innerHeight / 2);
      if (pose) at = pose;
    }
    const info = lightKindInfo(kind);
    const n = lights.filter((l) => l.spec.kind === kind).length + 1;
    const light = { id: createId('light'), name: `${info.label} ${n}`, floorId: floor.id, position: at, elevation: Math.min(info.elevation, floor.height - 0.05), spec: defaultLightSpec(kind), furnitureId: null };
    useProjectStore.getState().addLight(light);
    useUiStore.getState().select(light.id);
  };

  return (
    <>
      <div className="section">
        <h3 className="section-title">
          <Sun size={12} /> Daglicht
          <InfoTip position="right" text="De zonnestand volgt uit datum, tijd en de ligging van de woning (noordrichting). Zonlicht komt alleen door ramen en deuren naar binnen. Zichtbaar in de weergave Realistisch." />
        </h3>
        <label className="check">
          <input type="checkbox" checked={sun.enabled} onChange={(e) => setSun({ enabled: e.target.checked })} /> Daglicht aan
        </label>
        <div className="field-row">
          <label>
            <Compass size={12} /> Noorden
          </label>
          <input type="range" min={-180} max={180} step={1} value={sun.northAngle} onChange={(e) => setSun({ northAngle: Number(e.target.value) }, 'Noordrichting')} aria-label="Noordrichting in graden" />
          <span className="north-arrow" style={{ transform: `rotate(${sun.northAngle}deg)` }} aria-hidden>
            ↑
          </span>
        </div>
        <p className="muted small">Noorden ligt {sun.northAngle === 0 ? 'boven' : `${Math.abs(sun.northAngle)}° ${sun.northAngle > 0 ? 'rechtsom' : 'linksom'} van boven`} in de plattegrond.</p>
        <div className="field-row">
          <label>Datum</label>
          <input type="date" value={sun.date} onChange={(e) => e.target.value && setSun({ date: e.target.value }, 'Datum daglicht')} aria-label="Datum" />
        </div>
        <div className="field-row">
          <label>Tijd</label>
          <input type="range" min={0} max={1439} step={10} value={minutes} onChange={(e) => setSun({ time: minutesToTime(Number(e.target.value)) }, 'Tijd daglicht')} aria-label="Tijd" />
          <span className="mono">{sun.time}</span>
        </div>
        <div className="seg">
          {[
            ['2027-03-21', 'Lente'],
            ['2027-06-21', 'Zomer'],
            ['2027-09-21', 'Herfst'],
            ['2027-12-21', 'Winter'],
          ].map(([d, l]) => (
            <button key={d} type="button" className={sun.date === d ? 'on' : ''} onClick={() => setSun({ date: d }, `Seizoen: ${l}`)}>
              {l}
            </button>
          ))}
        </div>
        <div className="seg">
          <button type="button" className={sun.sky === 'sunny' ? 'on' : ''} onClick={() => setSun({ sky: 'sunny' }, 'Zonnig')}>
            Zonnig
          </button>
          <button type="button" className={sun.sky === 'cloudy' ? 'on' : ''} onClick={() => setSun({ sky: 'cloudy' }, 'Bewolkt')}>
            Bewolkt
          </button>
        </div>
        <div className="field-row">
          <label>Sterkte</label>
          <input type="range" min={0} max={3} step={0.05} value={sun.strength} onChange={(e) => setSun({ strength: Number(e.target.value) }, 'Sterkte daglicht')} aria-label="Sterkte daglicht" />
        </div>
        <p className="muted small" data-testid="sun-info">
          Zon: {pos.elevation > 0 ? `${fmt(pos.elevation)}° boven de horizon, uit het ${compass(pos.azimuth)} (${fmt(pos.azimuth, 0)}°)` : 'onder de horizon'} · daglicht {Math.round(daylightFactor(pos) * 100)}%
        </p>
      </div>

      <div className="section">
        <h3 className="section-title">
          <Lightbulb size={12} /> Kunstlicht
          <InfoTip position="right" text="Lichtsterkte in lumen (zoals op de verpakking) en kleurtemperatuur in Kelvin. 2200–3000 K is warm wit. Een lamp uit je productbibliotheek maak je werkend via de eigenschappen van dat meubel." />
        </h3>
        <div className="light-add">
          {LIGHT_KINDS.map((k) => (
            <button key={k.id} type="button" className="btn small" onClick={() => addLight(k.id)}>
              <Plus size={11} /> {k.label}
            </button>
          ))}
        </div>
        {onFloor.length === 0 ? (
          <p className="muted small">Nog geen lampen. Kies hierboven een soort; de lamp komt in het midden van de geselecteerde ruimte.</p>
        ) : (
          <ul className="light-list">
            {onFloor.map((l) => (
              <li key={l.id}>
                <button type="button" className={selectedId === l.id ? 'on' : ''} onClick={() => useUiStore.getState().select(l.id)}>
                  <span className="dot" style={{ background: l.spec.on ? l.spec.color ?? kelvinToHex(l.spec.kelvin) : '#555' }} />
                  {l.name}
                  <span className="muted">
                    {l.spec.lumen} lm · {l.spec.kelvin} K{l.furnitureId ? ' · gekoppeld' : ''}
                  </span>
                </button>
                <input type="checkbox" checked={l.spec.on} onChange={(e) => useProjectStore.getState().updateLight(l.id, { spec: { on: e.target.checked } }, e.target.checked ? 'Lamp aan' : 'Lamp uit')} aria-label={`${l.name} aan`} />
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="section">
        <h3 className="section-title">Weergave</h3>
        {quality === 'design' && (
          <p className="muted small">
            Licht en schaduw zie je in de 3D-weergave met <strong>Realistisch</strong>.{' '}
            <button type="button" className="link" onClick={() => {
              useUiStore.getState().setViewMode('3d');
              useVisualStore.getState().setQuality('realistic');
            }}>
              Nu bekijken
            </button>
          </p>
        )}
        <div className="field-row">
          <label>Belichting</label>
          <input type="range" min={0.25} max={4} step={0.05} value={exposure} onChange={(e) => useVisualStore.getState().setExposure(Number(e.target.value))} aria-label="Belichting" />
          <span className="mono">{fmt(exposure, 2)}</span>
        </div>
        <PerfSelect />
      </div>
    </>
  );
}

function compass(az: number): string {
  const names = ['noorden', 'noordoosten', 'oosten', 'zuidoosten', 'zuiden', 'zuidwesten', 'westen', 'noordwesten'];
  return names[Math.round(az / 45) % 8];
}

export function PerfSelect() {
  const perf = useVisualStore((s) => s.perf);
  return (
    <>
      <div className="field-row">
        <label>Prestaties</label>
        <select value={perf} onChange={(e) => useVisualStore.getState().setPerf(e.target.value as PerfLevel)} aria-label="Prestatiestand">
          {(Object.keys(PERF_SETTINGS) as PerfLevel[]).map((k) => (
            <option key={k} value={k}>{PERF_SETTINGS[k].label}</option>
          ))}
        </select>
      </div>
      <p className="muted small">{PERF_SETTINGS[perf].note}</p>
    </>
  );
}
