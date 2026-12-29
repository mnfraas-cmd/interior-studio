import { Trash2, Unlink } from 'lucide-react';
import { kelvinToHex } from '../../core/lightColor';
import { LIGHT_KINDS, lightKindInfo, type LightElement, type LightKind } from '../../model/lighting';
import { useProjectStore } from '../../store/projectStore';
import { useUiStore } from '../../store/uiStore';
import { MAX_SHADOW_LIGHTS } from '../../viewport/SceneLighting';
import { LengthInput } from '../LengthInput';

const KELVIN_PRESETS = [2200, 2700, 3000, 4000, 5000];

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="field-row">
      <label>{label}</label>
      {children}
    </div>
  );
}

/** Eigenschappen van een lamp: soort, plaats, lichtstroom, kleurtemperatuur, bundel, richting, schaduw. */
export function LightProperties({ light }: { light: LightElement }) {
  const update = useProjectStore((s) => s.updateLight);
  const furniture = useProjectStore((s) => (light.furnitureId ? s.project.elements.find((e) => e.id === light.furnitureId) : undefined));
  const shadowCount = useProjectStore((s) => s.project.lights.filter((l) => l.spec.castShadow && l.spec.on).length);
  const s = light.spec;
  const directional = s.kind === 'spot' || s.kind === 'wall';
  const area = s.kind === 'strip' || s.kind === 'indirect';
  return (
    <div className="light-props">
      <div className="element-type">Lamp · {lightKindInfo(s.kind).label}</div>
      <div className="section">
        <Row label="Naam">
          <input className="input text" value={light.name} onChange={(e) => update(light.id, { name: e.target.value }, 'Naam lamp')} aria-label="Naam van de lamp" />
        </Row>
        <Row label="Soort">
          <select
            value={s.kind}
            onChange={(e) => {
              const k = lightKindInfo(e.target.value as LightKind);
              update(light.id, { spec: { kind: k.id, beamAngle: k.beam, pitch: k.pitch, length: k.id === 'strip' ? 2 : s.length } }, 'Soort lamp');
            }}
            aria-label="Soort lamp"
          >
            {LIGHT_KINDS.map((k) => (
              <option key={k.id} value={k.id}>{k.label}</option>
            ))}
          </select>
        </Row>
        <Row label="Aan">
          <input type="checkbox" checked={s.on} onChange={(e) => update(light.id, { spec: { on: e.target.checked } }, e.target.checked ? 'Lamp aan' : 'Lamp uit')} aria-label="Lamp aan" />
        </Row>
      </div>
      <div className="section">
        <h4>{furniture ? `Gekoppeld aan ${furniture.name}` : 'Plaats'}</h4>
        {furniture && <p className="muted small">De lamp beweegt mee met het meubel. Positie en hoogte zijn ten opzichte van het meubel.</p>}
        <Row label={furniture ? 'Opzij' : 'X'}>
          <LengthInput value={light.position.x} onCommit={(x) => update(light.id, { position: { ...light.position, x } }, 'Lamp verplaatsen')} ariaLabel="Positie X van de lamp" />
        </Row>
        <Row label={furniture ? 'Naar voren' : 'Z'}>
          <LengthInput value={light.position.z} onCommit={(z) => update(light.id, { position: { ...light.position, z } }, 'Lamp verplaatsen')} ariaLabel="Positie Z van de lamp" />
        </Row>
        <Row label="Hoogte">
          <LengthInput value={light.elevation} min={0} onCommit={(elevation) => update(light.id, { elevation }, 'Hoogte lamp')} ariaLabel="Hoogte van de lichtbron" />
        </Row>
        {furniture && (
          <button type="button" className="btn small" onClick={() => update(light.id, { furnitureId: null, floorId: furniture.floorId, position: 'position' in furniture ? { ...(furniture as { position: { x: number; z: number } }).position } : light.position }, 'Lamp ontkoppelen')}>
            <Unlink size={12} /> Ontkoppelen
          </button>
        )}
      </div>
      <div className="section">
        <h4>Licht</h4>
        <Row label="Lichtstroom">
          <input type="number" min={0} max={20000} step={50} value={s.lumen} onChange={(e) => update(light.id, { spec: { lumen: Math.max(0, Number(e.target.value) || 0) } }, 'Lichtstroom')} aria-label="Lichtstroom in lumen" />
          <span className="muted">lm</span>
        </Row>
        <Row label="Kleurtemp.">
          <input type="range" min={2200} max={6500} step={50} value={s.kelvin} onChange={(e) => update(light.id, { spec: { kelvin: Number(e.target.value), color: null } }, 'Kleurtemperatuur')} aria-label="Kleurtemperatuur in Kelvin" />
          <span className="mono">{s.kelvin} K</span>
        </Row>
        <div className="kelvin-presets">
          {KELVIN_PRESETS.map((k) => (
            <button key={k} type="button" className={s.kelvin === k && !s.color ? 'on' : ''} onClick={() => update(light.id, { spec: { kelvin: k, color: null } }, `${k} K`)} style={{ borderBottomColor: kelvinToHex(k) }}>
              {k}
            </button>
          ))}
        </div>
        <Row label="Eigen kleur">
          <input type="checkbox" checked={!!s.color} onChange={(e) => update(light.id, { spec: { color: e.target.checked ? kelvinToHex(s.kelvin) : null } }, 'Lichtkleur')} aria-label="Eigen lichtkleur gebruiken" />
          {s.color && <input type="color" value={s.color} onChange={(e) => update(light.id, { spec: { color: e.target.value } }, 'Lichtkleur')} aria-label="Lichtkleur" />}
        </Row>
        {directional && (
          <Row label="Stralingshoek">
            <input type="range" min={10} max={160} step={1} value={s.beamAngle} onChange={(e) => update(light.id, { spec: { beamAngle: Number(e.target.value) } }, 'Stralingshoek')} aria-label="Stralingshoek in graden" />
            <span className="mono">{s.beamAngle}°</span>
          </Row>
        )}
        {(directional || area) && (
          <>
            <Row label="Kanteling">
              <input type="range" min={-90} max={90} step={1} value={s.pitch} onChange={(e) => update(light.id, { spec: { pitch: Number(e.target.value) } }, 'Richting lamp')} aria-label="Kanteling in graden" />
              <span className="mono">{s.pitch}°</span>
            </Row>
            <Row label="Draaiing">
              <input type="range" min={-180} max={180} step={1} value={s.yaw} onChange={(e) => update(light.id, { spec: { yaw: Number(e.target.value) } }, 'Richting lamp')} aria-label="Draaiing in graden" />
              <span className="mono">{s.yaw}°</span>
            </Row>
          </>
        )}
        {area && (
          <Row label="Lengte">
            <LengthInput value={s.length} min={0.1} onCommit={(length) => update(light.id, { spec: { length } }, 'Lengte ledstrip')} ariaLabel="Lengte van de ledstrip" />
          </Row>
        )}
        {!area && (
          <Row label="Schaduw">
            <input type="checkbox" checked={s.castShadow} onChange={(e) => update(light.id, { spec: { castShadow: e.target.checked } }, 'Schaduw lamp')} aria-label="Lamp werpt schaduw" />
          </Row>
        )}
        {!area && s.castShadow && shadowCount > MAX_SHADOW_LIGHTS && (
          <p className="warn-note small">Er werpen {shadowCount} lampen schaduw. Voor de snelheid tonen alleen de eerste {MAX_SHADOW_LIGHTS} een schaduw.</p>
        )}
        {area && <p className="muted small">Ledstrips en indirect licht zijn vlaklichten: zacht licht zonder harde schaduw.</p>}
      </div>
      <div className="prop-actions">
        <button
          type="button"
          className="btn danger"
          onClick={() => {
            useProjectStore.getState().removeLight(light.id);
            useUiStore.getState().select(null);
          }}
        >
          <Trash2 size={14} /> Verwijderen
        </button>
      </div>
    </div>
  );
}
