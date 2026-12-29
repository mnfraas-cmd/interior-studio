import { Eraser, PanelTop, RefreshCw } from 'lucide-react';
import { formatNumber } from '../../core/units';
import { materialCategoryLabel, textureScaleKnown, type Material } from '../../model/materials';
import { getFinish, targetKey, type SurfaceTarget } from '../../model/surfaceTarget';
import { useMaterialStore } from '../../store/materialStore';
import { useProjectStore } from '../../store/projectStore';
import { useUiStore } from '../../store/uiStore';
import { surfaceMode, MODE } from '../../viewport/surfaceMaterial';
import { wallpaperChecks } from '../../core/wallpaper';
import { IconButton } from '../IconButton';
import { LengthInput } from '../LengthInput';
import { ValueInput } from '../ValueInput';
import { applyMaterialTo } from '../materialActions';
import { MaterialThumb } from './MaterialSwatch';

const deg = (v: number) => formatNumber((v * 180) / Math.PI, 1);
const parseDeg = (t: string) => {
  const n = Number(t.replace(',', '.').replace('°', '').trim());
  return Number.isFinite(n) ? (n * Math.PI) / 180 : null;
};

/** Materiaalkeuze voor één oppervlak, met de instellingen die bij dat materiaal horen. */
export function FinishEditor({ target, inherited = false, compact = false }: { target: SurfaceTarget; inherited?: boolean; compact?: boolean }) {
  const project = useProjectStore((s) => s.project);
  const library = useMaterialStore((s) => s.materials);
  const finish = getFinish(project, target);
  if (!finish) return null;
  const material = finish.materialId ? project.materials.find((m) => m.id === finish.materialId) : undefined;
  const libVersion = material ? library.find((m) => m.id === material.id) : undefined;
  const newer = libVersion && material && libVersion.updatedAt > material.updatedAt;
  const update = (patch: Parameters<ReturnType<typeof useProjectStore.getState>['updateFinish']>[1], label: string) => useProjectStore.getState().updateFinish(target, patch, label);
  const mode = material ? surfaceMode(material) : null;
  const options: Material[] = [...new Map([...project.materials, ...library].map((m) => [m.id, m])).values()]
    .filter((m) => !(m.category === 'wallpaper' || m.category === 'mural') || target.kind === 'wall' || target.kind === 'ceiling')
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name, 'nl'));

  return (
    <div className="finish-editor">
      <div className="finish-current">
        {material ? <MaterialThumb material={material} /> : <div className="mat-thumb empty" />}
        <select
          className="mini-select"
          aria-label="Materiaal"
          value={material?.id ?? ''}
          onChange={(e) => (e.target.value ? applyMaterialTo(e.target.value, target) : useProjectStore.getState().applyMaterial(target, null))}
        >
          <option value="">Standaardafwerking</option>
          {options.map((m) => (
            <option key={m.id} value={m.id}>
              {materialCategoryLabel(m.category)} · {m.name}
            </option>
          ))}
        </select>
        {material && (
          <IconButton tip="Materiaal verwijderen" onClick={() => useProjectStore.getState().applyMaterial(target, null)}>
            <Eraser size={14} />
          </IconButton>
        )}
      </div>
      {(target.kind === 'floor' || target.kind === 'ceiling' || target.kind === 'wall') && <SurfaceAiLock target={target} />}
      {material && !textureScaleKnown(material) && <p className="warn-note small">Textuurmaat onbekend: de textuur wordt niet getoond. Vul de maat in bij het materiaal.</p>}
      {material && textureScaleKnown(material) && wallpaperChecks(material).map((m) => <p key={m} className="warn-note small">{m}</p>)}
      {newer && (
        <button type="button" className="btn small" onClick={() => useProjectStore.getState().syncMaterial(libVersion!)}>
          <RefreshCw size={12} /> Nieuwere versie uit bibliotheek gebruiken
        </button>
      )}
      {material && !compact && target.kind !== 'slot' && (
        <>
          {target.kind === 'wall' && (mode === MODE.wallpaper || mode === MODE.mural) && (
            <label className="check small">
              <input type="checkbox" checked={!!finish.continuous} onChange={(e) => update({ continuous: e.target.checked }, e.target.checked ? 'patroon doorlopend rondom hoek' : 'patroon per wand opnieuw')} />
              Doorlopend rondom hoeken (anders per wand opnieuw beginnen)
            </label>
          )}
          {inherited && <p className="muted small">Volgt de wand links hiervan: verschuiven gebeurt daar.</p>}
          {mode === MODE.wallpaper && !inherited && (
            <>
              <div className="field-row">
                <label data-tip="Positie van de eerste naad vanaf de linkerrand van dit vlak">Eerste baan</label>
                <LengthInput ariaLabel="Startpositie eerste behangbaan" value={finish.stripStart ?? 0} min={-5} max={50} onCommit={(stripStart) => update({ stripStart }, 'startpositie eerste baan')} />
              </div>
              <div className="field-row">
                <label data-tip="Verticale patroonpositie">Patroonhoogte</label>
                <LengthInput ariaLabel="Verticale patroonoffset" value={finish.offsetV} min={-10} max={10} onCommit={(offsetV) => update({ offsetV }, 'verticale patroonoffset')} />
              </div>
              <div className="field-row">
                <label data-tip="Horizontale verschuiving van het patroon binnen de baan">Horizontaal</label>
                <LengthInput ariaLabel="Horizontale patroonoffset" value={finish.offsetU} min={-5} max={5} onCommit={(offsetU) => update({ offsetU }, 'horizontale patroonoffset')} />
              </div>
            </>
          )}
          {mode === MODE.mural && (
            <>
              <div className="field-row">
                <label>Links</label>
                <LengthInput ariaLabel="Fotobehang vanaf links" value={finish.muralX ?? 0} min={-30} max={30} onCommit={(muralX) => update({ muralX }, 'positie fotobehang')} />
              </div>
              <div className="field-row">
                <label>Vanaf vloer</label>
                <LengthInput ariaLabel="Fotobehang vanaf vloer" value={finish.muralY ?? 0} min={-10} max={10} onCommit={(muralY) => update({ muralY }, 'positie fotobehang')} />
              </div>
              <div className="field-row">
                <label data-tip="Proportioneel: breedte en hoogte samen, zonder vervorming. 100% = werkelijke maat.">Schaal</label>
                <ValueInput ariaLabel="Schaalcorrectie fotobehang" value={finish.muralScale ?? 1} min={0.25} max={4} format={(v) => formatNumber(v * 100, 1)} parse={(t) => { const n = Number(t.replace(',', '.').replace('%', '')); return Number.isFinite(n) ? n / 100 : null; }} suffix="%" onCommit={(muralScale) => update({ muralScale }, 'schaal fotobehang')} />
              </div>
            </>
          )}
          {mode !== MODE.wallpaper && mode !== MODE.mural && (
            <>
              <div className="field-pair labeled">
                <div className="axis">
                  <span>X</span>
                  <LengthInput ariaLabel="Patroonverschuiving horizontaal" value={finish.offsetU} min={-20} max={20} onCommit={(offsetU) => update({ offsetU }, 'patroon verschuiven')} />
                </div>
                <div className="axis">
                  <span>Y</span>
                  <LengthInput ariaLabel="Patroonverschuiving verticaal" value={finish.offsetV} min={-20} max={20} onCommit={(offsetV) => update({ offsetV }, 'patroon verschuiven')} />
                </div>
              </div>
              <div className="field-row">
                <label>{mode === MODE.layout ? 'Legrichting' : 'Draaiing'}</label>
                <ValueInput ariaLabel="Draaiing van het patroon" value={finish.rotation} format={deg} parse={parseDeg} suffix="°" onCommit={(rotation) => update({ rotation }, 'patroon draaien')} />
              </div>
            </>
          )}
          {target.kind === 'wall' && (
            <button type="button" className="btn small wide" onClick={() => useUiStore.getState().openWallView(target.wallId, target.side)}>
              <PanelTop size={13} /> Wandaanzicht openen
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** Fase 8D: materiaal van dit oppervlak vergrendelen voor de AI. */
function SurfaceAiLock({ target }: { target: SurfaceTarget }) {
  const key = targetKey(target);
  const locked = useProjectStore((s) => (s.project.aiLocks?.surfaceKeys ?? []).includes(key));
  return (
    <label className="check small">
      <input
        type="checkbox"
        checked={locked}
        onChange={(e) =>
          useProjectStore.getState().commit(e.target.checked ? 'Oppervlak vergrendelen voor AI' : 'Oppervlak ontgrendelen voor AI', (draft) => {
            const l = draft.aiLocks ?? { elementIds: [], surfaceKeys: [] };
            l.surfaceKeys = e.target.checked ? [...new Set([...l.surfaceKeys, key])] : l.surfaceKeys.filter((x) => x !== key);
            draft.aiLocks = l;
          })
        }
      />{' '}
      Materiaal vergrendeld voor AI
    </label>
  );
}
