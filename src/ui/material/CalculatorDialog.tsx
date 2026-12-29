import { useMemo, useState } from 'react';
import {
  DEFAULT_FLOOR_ASSUMPTIONS,
  DEFAULT_PAINT_ASSUMPTIONS,
  DEFAULT_TILE_ASSUMPTIONS,
  DEFAULT_WALLPAPER_ASSUMPTIONS,
  floorByArea,
  layoutCount,
  paintLiters,
  wallpaperRolls,
  type WallInput,
} from '../../core/calculators';
import { pointInPolygon, polygonArea } from '../../core/polygon';
import { allFaceSurfaces, effectiveFinishes, faceKey, type FaceSurface } from '../../core/surfaces';
import { computeWallGeometries } from '../../core/walls';
import { formatLength, formatNumber } from '../../core/units';
import { materialCategoryLabel, type Material } from '../../model/materials';
import type { AreaElement, OpeningElement, WallElement } from '../../model/types';
import { useProjectStore } from '../../store/projectStore';
import { useActiveFloor } from '../../store/selectors';
import { useUiStore } from '../../store/uiStore';
import { Dialog } from '../Dialog';
import { LengthInput } from '../LengthInput';

/**
 * Materiaalcalculators per ruimte. Alle aannames staan bovenaan en zijn aanpasbaar.
 * Ontbrekende gegevens worden gemeld; er wordt niets geschat.
 */

const euro = (v: number | null) => (v === null ? '—' : `€ ${formatNumber(v, 2)}`);

/** Wandvlakken die bij deze ruimte horen: een punt net voor het vlak ligt binnen de vloercontour. */
export function facesOfRoom(faces: FaceSurface[], area: AreaElement): FaceSurface[] {
  return faces.filter((f) => {
    if (f.length < 0.05) return false;
    const dx = (f.right.x - f.left.x) / f.length;
    const dz = (f.right.z - f.left.z) / f.length;
    const mid = { x: (f.left.x + f.right.x) / 2 - dz * 0.05, z: (f.left.z + f.right.z) / 2 + dx * 0.05 };
    return pointInPolygon(mid, area.points);
  });
}

function Pct({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <label className="assume">
      {label}
      <input type="number" min={0} max={100} step={1} value={value} onChange={(e) => onChange(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} aria-label={label} />%
    </label>
  );
}

export function CalculatorDialog() {
  const open = useUiStore((s) => s.dialog === 'calculator');
  const project = useProjectStore((s) => s.project);
  const floor = useActiveFloor();
  const unit = project.settings.displayUnit;
  const [wp, setWp] = useState(DEFAULT_WALLPAPER_ASSUMPTIONS);
  const [tile, setTile] = useState(DEFAULT_TILE_ASSUMPTIONS);
  const [floorA, setFloorA] = useState(DEFAULT_FLOOR_ASSUMPTIONS);
  const [paint, setPaint] = useState(DEFAULT_PAINT_ASSUMPTIONS);

  const data = useMemo(() => {
    const onFloor = project.elements.filter((e) => e.floorId === floor.id);
    const walls = onFloor.filter((e): e is WallElement => e.type === 'wall');
    const openings = onFloor.filter((e): e is OpeningElement => e.type === 'opening');
    const faces = allFaceSurfaces(computeWallGeometries(walls, openings).values());
    const finishes = effectiveFinishes(faces);
    const areas = onFloor.filter((e): e is AreaElement => e.type === 'area');
    return { faces, finishes, areas };
  }, [project.elements, floor.id]);

  if (!open) return null;
  const close = () => useUiStore.getState().setDialog(null);
  const mat = (id: string | null | undefined) => (id ? project.materials.find((m) => m.id === id) : undefined);

  const rooms = data.areas.map((area) => {
    const faces = facesOfRoom(data.faces, area);
    const lines: { what: string; material: Material; detail: string; missing: string[]; cost: number | null }[] = [];
    // Wanden, gegroepeerd per materiaal
    const byMaterial = new Map<string, FaceSurface[]>();
    for (const f of faces) {
      const id = data.finishes.get(faceKey(f.wallId, f.side))?.materialId;
      if (id) byMaterial.set(id, [...(byMaterial.get(id) ?? []), f]);
    }
    for (const [id, fs] of byMaterial) {
      const m = mat(id);
      if (!m) continue;
      if (m.wallpaper || m.category === 'mural') {
        if (m.category === 'mural') {
          lines.push({ what: 'Fotobehang', material: m, detail: `${fs.length} wand(en); bestel per wand de opgegeven maat`, missing: m.mural?.totalWidth ? [] : ['maat fotobehang'], cost: m.price !== null && m.priceUnit === 'piece' ? m.price * fs.length : null });
          continue;
        }
        const inputs: WallInput[] = fs.map((f) => ({ name: f.name, width: f.length, height: f.height, stripStart: data.finishes.get(faceKey(f.wallId, f.side))?.stripStart ?? 0, openings: f.openings }));
        const r = wallpaperRolls(m, inputs, wp);
        lines.push({
          what: 'Behang',
          material: m,
          detail: r.missing.length ? '' : `${r.strips.length} banen · ${r.rolls} ${r.rolls === 1 ? 'rol' : 'rollen'} · patroonverlies ${formatLength(r.patternWaste, unit)} · restlengte ${formatLength(r.leftover, unit)}`,
          missing: r.missing,
          cost: r.cost,
        });
      } else if (m.category === 'paint') {
        const net = fs.reduce((s, f) => s + f.netArea, 0);
        const r = paintLiters(m, net, { ...paint, coats: paint.coats || m.paint?.coats || 2 });
        lines.push({ what: 'Muurverf', material: m, detail: r.liters === null ? '' : `${formatNumber(net, 2)} m² netto · ${formatNumber(r.liters, 1)} liter${r.packages ? ` · ${r.packages} blik(ken)` : ''}`, missing: r.missing, cost: r.cost });
      } else if (m.layout) {
        // Wandtegels: per vlak een rechthoek; benadering per vlak zonder openingen.
        const net = fs.reduce((s, f) => s + f.netArea, 0);
        const units = m.layout.width > 0 && m.layout.length > 0 ? Math.ceil((net / ((m.layout.width + m.layout.joint) * (m.layout.length + m.layout.joint))) * (1 + tile.wastePercent / 100)) : null;
        lines.push({ what: 'Wandtegels', material: m, detail: units ? `${formatNumber(net, 2)} m² netto · ${units} tegels incl. ${tile.wastePercent}% snijverlies` : '', missing: units ? [] : ['tegelmaat'], cost: units && m.price !== null ? (m.priceUnit === 'piece' ? units * m.price : m.priceUnit === 'm2' ? units * m.layout.width * m.layout.length * m.price : null) : null });
      } else {
        const net = fs.reduce((s, f) => s + f.netArea, 0);
        lines.push({ what: materialCategoryLabel(m.category), material: m, detail: `${formatNumber(net, 2)} m² netto`, missing: [], cost: m.price !== null && m.priceUnit === 'm2' ? net * m.price : null });
      }
    }
    // Vloer
    const fm = mat(area.finish?.materialId);
    if (fm) {
      if (fm.layout && fm.layout.width > 0) {
        const r = layoutCount(fm, area.points, fm.layout.unit === 'plank' ? floorA : tile, { x: area.finish.offsetU, z: area.finish.offsetV }, area.finish.rotation);
        lines.push({
          what: fm.layout.unit === 'plank' ? 'Vloer (planken)' : 'Vloer (tegels)',
          material: fm,
          detail: `${formatNumber(r.area, 2)} m² netto · ${r.fullUnits} hele en ${r.cutUnits} gesneden ${fm.layout.unit === 'plank' ? 'planken' : 'tegels'} · ${r.unitsWithWaste} incl. ${r.assumptions.wastePercent}% verlies${r.packages ? ` · ${r.packages} pak(ken)` : ''}`,
          missing: r.missing,
          cost: r.cost,
        });
      } else {
        const r = floorByArea(fm, polygonArea(area.points), floorA);
        lines.push({ what: 'Vloer', material: fm, detail: `${formatNumber(r.area, 2)} m² netto · ${formatNumber(r.areaWithWaste, 2)} m² incl. ${floorA.wastePercent}% verlies${r.packages ? ` · ${r.packages} pak(ken)` : ''}`, missing: fm.layout ? ['tegel- of plankmaat'] : [], cost: r.cost });
      }
    }
    const cm = mat(area.ceiling?.materialId);
    if (cm?.category === 'paint') {
      const r = paintLiters(cm, polygonArea(area.points), paint);
      lines.push({ what: 'Plafond', material: cm, detail: r.liters === null ? '' : `${formatNumber(polygonArea(area.points), 2)} m² · ${formatNumber(r.liters, 1)} liter`, missing: r.missing, cost: r.cost });
    }
    const known = lines.filter((x) => x.cost !== null);
    return { area, lines, total: known.reduce((s, x) => s + (x.cost ?? 0), 0), incomplete: lines.some((x) => x.cost === null) };
  });

  return (
    <Dialog title={`Materiaalcalculator · ${floor.name}`} onClose={close} wide>
      <div className="assumptions">
        <h4>Aannames</h4>
        <div className="assume-row">
          <span>Behang:</span>
          <label className="assume">
            bijsnijden per baan
            <LengthInput ariaLabel="Bijsnijden per baan" value={wp.trim} min={0} max={0.5} onCommit={(trim) => setWp({ ...wp, trim })} />
          </label>
          <Pct label="reserve" value={wp.reservePercent} onChange={(reservePercent) => setWp({ ...wp, reservePercent })} />
          <label className="assume">
            <input type="checkbox" checked={wp.subtractOpenings} onChange={(e) => setWp({ ...wp, subtractOpenings: e.target.checked })} /> stukken boven en onder ramen en deuren apart snijden
          </label>
        </div>
        <div className="assume-row">
          <span>Tegels:</span>
          <Pct label="snijverlies" value={tile.wastePercent} onChange={(wastePercent) => setTile({ wastePercent })} />
          <span>Vloer:</span>
          <Pct label="snijverlies" value={floorA.wastePercent} onChange={(wastePercent) => setFloorA({ wastePercent })} />
          <span>Verf:</span>
          <label className="assume">
            lagen
            <input type="number" min={1} max={5} value={paint.coats} onChange={(e) => setPaint({ ...paint, coats: Math.max(1, Math.min(5, Number(e.target.value) || 1)) })} aria-label="Aantal lagen" />
          </label>
          <Pct label="extra" value={paint.wastePercent} onChange={(wastePercent) => setPaint({ ...paint, wastePercent })} />
        </div>
        <p className="muted small">
          Behang: iedere baan = wandhoogte + bijsnijden, afgerond op het patroonrapport (bij verspringende aanzet + de verspringing); banen worden over rollen verdeeld. Tegels en planken: geteld op de werkelijke verdeling in de vloercontour. Verf: netto wandoppervlak × lagen ÷ dekking.
        </p>
      </div>
      {rooms.length === 0 && <p className="muted">Er zijn nog geen ruimtes (vloeren) op deze verdieping. Maak ze in Bouwen met “Ruimtes maken uit muren”.</p>}
      {rooms.map(({ area, lines, total, incomplete }) => (
        <div key={area.id} className="calc-room">
          <h4>
            {area.name} <span className="muted small">{formatNumber(polygonArea(area.points), 2)} m²</span>
          </h4>
          {lines.length === 0 ? (
            <p className="muted small">Nog geen materialen toegepast.</p>
          ) : (
            <table className="calc-table">
              <tbody>
                {lines.map((x, i) => (
                  <tr key={i}>
                    <td>{x.what}</td>
                    <td>{x.material.name}</td>
                    <td>{x.missing.length ? <span className="warn-note small">Ontbreekt: {x.missing.join(', ')}</span> : x.detail}</td>
                    <td className="num">{euro(x.cost)}</td>
                  </tr>
                ))}
                <tr className="total">
                  <td colSpan={3}>Totaal{incomplete ? ' (prijs niet overal bekend)' : ''}</td>
                  <td className="num">{euro(total)}</td>
                </tr>
              </tbody>
            </table>
          )}
        </div>
      ))}
    </Dialog>
  );
}
