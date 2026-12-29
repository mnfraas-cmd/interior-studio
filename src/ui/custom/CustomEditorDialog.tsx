import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignEndHorizontal,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignEndVertical,
  Box,
  Circle,
  Copy,
  Download,
  FlipHorizontal2,
  Group,
  Hexagon,
  RectangleHorizontal,
  Redo2,
  RotateCw,
  Square,
  Trash2,
  Undo2,
  Ungroup,
  Unlink,
  X,
} from 'lucide-react';
import { createId } from '../../core/ids';
import { aroundOpeningConfig, designConflicts, placementOnFace } from '../../core/customPlacement';
import { faceSurface } from '../../core/surfaces';
import { formatLength, formatNumber } from '../../core/units';
import { computeWallGeometries } from '../../core/walls';
import {
  cabinetWidth,
  CONFIGURATORS,
  cutList,
  designBounds,
  designElevation,
  designParts,
  detachDesign,
  newPart,
  normalizeDesign,
  PART_ROLES,
  placedParts,
  SHAPE_LABELS,
  type CabinetConfig,
  type CustomDesign,
  type CustomPart,
  type Grain,
  type PartRole,
  type PartShape,
} from '../../model/custom';
import { designMaterialIds, productFromDesign } from '../../model/customProduct';
import { materialCategoryLabel, type Material } from '../../model/materials';
import type { FurnitureElement, OpeningElement, WallElement } from '../../model/types';
import { useCustomEditorStore } from '../../store/customEditorStore';
import { newProduct, useLibraryStore } from '../../store/libraryStore';
import { useMaterialStore } from '../../store/materialStore';
import { useStatusStore } from '../../store/projectActions';
import { useProjectStore } from '../../store/projectStore';
import { useUiStore } from '../../store/uiStore';
import { downloadBlob } from '../../persistence/fileExport';
import { IconButton } from '../IconButton';
import { InfoTip } from '../InfoTip';
import { LengthInput } from '../LengthInput';
import { ValueInput } from '../ValueInput';
import { CabinetPanel, ShelfPanel } from './ConfigPanel';
import { OrthoView, VIEW_LABELS, type ViewKind } from './OrthoView';
import { Preview3D } from './Preview3D';

/**
 * De maatwerkeditor: configurator of vrije meubelbouw, met 3D-voorvertoning, voor-, zij- en
 * bovenaanzicht, maatlijnen, onderdelenlijst en eigenschappen. Wijzigingen zijn direct in alle
 * weergaven zichtbaar en hebben een eigen ongedaan maken / opnieuw.
 */

const deg = (v: number) => formatNumber((v * 180) / Math.PI, 1);
const parseDeg = (t: string) => {
  const n = Number(t.replace(',', '.').replace('°', '').trim());
  return Number.isFinite(n) ? (n * Math.PI) / 180 : null;
};
const r4 = (v: number) => Math.round(v * 100000) / 100000;

function useMaterialOptions(): Material[] {
  const lib = useMaterialStore((s) => s.materials);
  const proj = useProjectStore((s) => s.project.materials);
  return useMemo(
    () => [...new Map([...proj, ...lib].map((m) => [m.id, m])).values()].filter((m) => m.category !== 'wallpaper' && m.category !== 'mural').sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name, 'nl')),
    [lib, proj],
  );
}

function MaterialSelect({ value, onChange, label, options }: { value: string | null | undefined; onChange: (id: string | null) => void; label: string; options: Material[] }) {
  return (
    <select className="mini-select" aria-label={label} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">Kleur (geen materiaal)</option>
      {options.map((m) => (
        <option key={m.id} value={m.id}>
          {materialCategoryLabel(m.category)} · {m.name}
        </option>
      ))}
    </select>
  );
}

function bbox(p: CustomPart) {
  const b = designBounds([p]);
  return b;
}

export function CustomEditorDialog() {
  const session = useCustomEditorStore((s) => s.session);
  const project = useProjectStore((s) => s.project);
  const unit = project.settings.displayUnit;
  const options = useMaterialOptions();
  const [design, setDesignRaw] = useState<CustomDesign | null>(null);
  const [name, setName] = useState('');
  const [past, setPast] = useState<CustomDesign[]>([]);
  const [future, setFuture] = useState<CustomDesign[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [selectedModule, setSelectedModule] = useState<string | null>(null);
  const [tab, setTab] = useState<'props' | 'materials' | 'cutlist'>('props');
  const [around, setAround] = useState<{ start: number; end: number; depth: number; upperDepth: number; clearance: number; height: number; maxModule: number } | null>(null);
  const [aroundWarnings, setAroundWarnings] = useState<string[]>([]);
  const lastSession = useRef<unknown>(null);

  // Wandzijde en opening uit de context
  const wallCtx = useMemo(() => {
    const w = session?.context?.wall;
    if (!w) return null;
    const floorId = session!.context!.floorId;
    const walls = project.elements.filter((e): e is WallElement => e.type === 'wall' && e.floorId === floorId);
    const openings = project.elements.filter((e): e is OpeningElement => e.type === 'opening' && e.floorId === floorId);
    const geoms = computeWallGeometries(walls, openings);
    const g = geoms.get(w.wallId);
    if (!g) return null;
    return { face: faceSurface(g, w.side), geoms, floor: project.floors.find((f) => f.id === floorId)! };
  }, [session, project.elements, project.floors]);

  useEffect(() => {
    if (!session || lastSession.current === session) return;
    lastSession.current = session;
    setDesignRaw(structuredClone(session.design));
    setName(session.name);
    setPast([]);
    setFuture([]);
    setSelected([]);
    setTab('props');
    if (wallCtx && session.context?.wall?.openingId && session.design.configurator === 'aroundOpening' && !session.product) {
      const op = wallCtx.face.openings.find((o) => o.openingId === session.context!.wall!.openingId);
      const a = { start: 0, end: wallCtx.face.length, depth: 0.4, upperDepth: 0.35, clearance: 0.02, height: Math.min(wallCtx.floor.height, wallCtx.face.height), maxModule: 0.8 };
      if (op) {
        // Standaard: één kastbreedte naast de opening (of tot de hoek als dat minder is).
        a.start = Math.max(0, op.x0 - 0.62);
        a.end = Math.min(wallCtx.face.length, op.x1 + 0.62);
      }
      setAround(a);
      const r = aroundOpeningConfig(wallCtx.face, session.context.wall.openingId, a);
      setAroundWarnings(r.warnings);
      setDesignRaw((d) => (d ? { ...d, config: r.config } : d));
    } else setAround(null);
  }, [session, wallCtx]);

  const parts = useMemo(() => (design ? designParts(design) : []), [design]);
  const colorOf = (p: CustomPart) => options.find((m) => m.id === p.materialId)?.color ?? p.color;

  // Waar komt het te staan? Tegen de wandzijde, of op de plek van het bestaande exemplaar.
  const placement = useMemo(() => {
    if (!design || !parts.length) return null;
    const b = designBounds(parts);
    const depth = b.max[2] - b.min[2];
    const furniture = session?.context?.furnitureId ? project.elements.find((e): e is FurnitureElement => e.id === session.context!.furnitureId && e.type === 'furniture') : undefined;
    if (furniture) return { position: furniture.position, rotation: furniture.rotation, elevation: furniture.elevation };
    if (wallCtx) {
      const x = around ? (around.start + around.end) / 2 : wallCtx.face.length / 2;
      return { ...placementOnFace(wallCtx.face, x, depth), elevation: designElevation(design) };
    }
    return null;
  }, [design, parts, session, project.elements, wallCtx, around]);

  const conflicts = useMemo(() => {
    if (!design || !placement) return [];
    const floorId = session!.context!.floorId;
    const walls = project.elements.filter((e): e is WallElement => e.type === 'wall' && e.floorId === floorId);
    const openings = project.elements.filter((e): e is OpeningElement => e.type === 'opening' && e.floorId === floorId);
    const geoms = [...computeWallGeometries(walls, openings).values()];
    const faces = geoms.flatMap((g) => [faceSurface(g, 'left'), faceSurface(g, 'right')]);
    const furniture = project.elements.filter((e): e is FurnitureElement => e.type === 'furniture' && e.floorId === floorId);
    const floor = project.floors.find((f) => f.id === floorId)!;
    return designConflicts(placedParts(design), placement, { faces, walls: geoms, furniture, floorHeight: floor.height }, session?.context?.furnitureId);
  }, [design, placement, project, session]);

  if (!session || !design) return null;
  const close = () => useCustomEditorStore.getState().close();

  const setDesign = (next: CustomDesign) => {
    setPast((p) => [...p.slice(-80), design]);
    setFuture([]);
    setDesignRaw(next);
  };
  const undo = () => {
    const prev = past[past.length - 1];
    if (!prev) return;
    setPast(past.slice(0, -1));
    setFuture([design, ...future]);
    setDesignRaw(prev);
  };
  const redo = () => {
    const next = future[0];
    if (!next) return;
    setFuture(future.slice(1));
    setPast([...past, design]);
    setDesignRaw(next);
  };

  const free = design.mode === 'free';
  const select = (id: string | null, add: boolean) => {
    if (!id) return setSelected([]);
    const p = parts.find((x) => x.id === id);
    const ids = free && p?.groupId ? parts.filter((x) => x.groupId === p.groupId).map((x) => x.id) : [id];
    if (!add) return setSelected(ids);
    // Met Shift of ⌘: toevoegen of weer uit de selectie halen.
    setSelected(selected.includes(id) ? selected.filter((s) => !ids.includes(s)) : [...selected, ...ids.filter((x) => !selected.includes(x))]);
  };
  const updateParts = (ids: string[], fn: (p: CustomPart) => CustomPart) => setDesign({ ...design, parts: design.parts.map((p) => (ids.includes(p.id) ? fn(p) : p)) });
  const selParts = parts.filter((p) => selected.includes(p.id));

  // ---------- Vrije bewerkingen ----------
  const addPart = (shape: PartShape) => {
    const b = parts.length ? designBounds(parts) : null;
    const p = newPart(shape, { name: `${SHAPE_LABELS[shape]} ${design.parts.length + 1}` });
    if (b) p.position = [r4(b.max[0] + p.size[0] / 2 + 0.05), p.position[1], 0];
    setDesign({ ...design, parts: [...design.parts, p] });
    setSelected([p.id]);
  };
  const duplicate = () => {
    const groupMap = new Map<string, string>();
    const copies = selParts.map((p) => {
      const g = p.groupId ? groupMap.get(p.groupId) ?? (groupMap.set(p.groupId, createId('groep')), groupMap.get(p.groupId)!) : null;
      return { ...structuredClone(p), id: createId('deel'), name: `${p.name} (kopie)`, groupId: g, position: [r4(p.position[0] + 0.1), p.position[1], r4(p.position[2] + 0.1)] as [number, number, number] };
    });
    setDesign({ ...design, parts: [...design.parts, ...copies] });
    setSelected(copies.map((c) => c.id));
  };
  const remove = () => {
    if (design.parts.length - selected.length < 1) return useStatusStore.getState().setMessage('Een ontwerp heeft minstens één onderdeel.');
    setDesign({ ...design, parts: design.parts.filter((p) => !selected.includes(p.id)) });
    setSelected([]);
  };
  const selCenter = () => {
    const b = designBounds(selParts);
    return [(b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2];
  };
  const rotate90 = () => {
    const [cx, cz] = selCenter();
    updateParts(selected, (p) => {
      const dx = p.position[0] - cx;
      const dz = p.position[2] - cz;
      // Kwartslag om de verticale as, zelfde draairichting als rotation.y.
      return { ...p, position: [r4(cx + dz), p.position[1], r4(cz - dx)], rotationY: r4(p.rotationY + Math.PI / 2) };
    });
  };
  const mirror = () => {
    const [cx] = selCenter();
    updateParts(selected, (p) => ({ ...p, position: [r4(2 * cx - p.position[0]), p.position[1], p.position[2]], rotationY: -p.rotationY, mirror: !p.mirror }));
  };
  const align = (axis: 0 | 1 | 2, where: 'min' | 'max' | 'mid') => {
    if (selParts.length < 2) return;
    const anchor = bbox(selParts[0]);
    const target = where === 'min' ? anchor.min[axis] : where === 'max' ? anchor.max[axis] : (anchor.min[axis] + anchor.max[axis]) / 2;
    updateParts(selected.slice(1), (p) => {
      const b = bbox(p);
      const cur = where === 'min' ? b.min[axis] : where === 'max' ? b.max[axis] : (b.min[axis] + b.max[axis]) / 2;
      const pos = [...p.position] as [number, number, number];
      pos[axis] = r4(pos[axis] + target - cur);
      return { ...p, position: pos };
    });
  };
  const group = () => {
    const g = createId('groep');
    updateParts(selected, (p) => ({ ...p, groupId: g }));
  };
  const ungroup = () => updateParts(selected, (p) => ({ ...p, groupId: null }));

  // ---------- Configurator ----------
  const setConfig = (config: CustomDesign['config']) => setDesign({ ...design, config });
  const applyAround = (a: NonNullable<typeof around>) => {
    if (!wallCtx || !session.context?.wall?.openingId) return;
    setAround(a);
    const r = aroundOpeningConfig(wallCtx.face, session.context.wall.openingId, a);
    setAroundWarnings(r.warnings);
    const prev = design.config as CabinetConfig;
    setDesign({ ...design, config: { ...r.config, handle: prev.handle, board: prev.board, frontThickness: prev.frontThickness, base: prev.base } });
  };

  // ---------- Opslaan ----------
  const save = async (place: boolean) => {
    const lib = useLibraryStore.getState();
    const proj = useProjectStore.getState();
    const ctx = session.context;
    const existing = session.product;
    const instances = existing ? proj.project.elements.filter((e): e is FurnitureElement => e.type === 'furniture' && e.productId === existing.id) : [];
    // Alleen dit exemplaar: een nieuw ontwerp, zodat andere exemplaren niet veranderen.
    const asNew = !existing || (ctx?.scope === 'single' && instances.length > 1);
    const base = existing && !asNew ? existing : { ...newProduct('custom'), ...(existing ? { category: existing.category } : {}) };
    const product = productFromDesign(normalizeDesign(design), base, asNew && existing ? `${name} (eigen variant)` : name);
    if (!product.width || !product.depth || !product.height) return useStatusStore.getState().setMessage('Het ontwerp heeft geen afmetingen.');
    product.category = existing?.category ?? 'custom';
    await lib.save(product);
    const saved = useLibraryStore.getState().products.find((p) => p.id === product.id)!;
    const mats = designMaterialIds(design).map((id) => options.find((m) => m.id === id)).filter((m): m is Material => !!m);
    if (ctx?.furnitureId) {
      if (asNew) {
        // Het bewerkte exemplaar krijgt het nieuwe ontwerp; maten en hoogte gaan mee.
        proj.commit(`${saved.name}: eigen ontwerp voor dit exemplaar`, (draft) => {
          if (!draft.products.some((p) => p.id === saved.id)) draft.products.push(structuredClone(saved));
          for (const m of mats) if (!draft.materials.some((x) => x.id === m.id)) draft.materials.push(structuredClone(m));
          const f = draft.elements.find((e) => e.id === ctx.furnitureId);
          if (f?.type === 'furniture') Object.assign(f, { productId: saved.id, width: saved.width, depth: saved.depth, height: saved.height, name: saved.name, slotOverrides: {} });
        });
      } else proj.syncProduct(saved, mats);
    } else if (existing && proj.project.products.some((p) => p.id === existing.id)) proj.syncProduct(saved, mats);
    if (place && placement && ctx && !ctx.furnitureId) {
      proj.placeProduct(saved, ctx.floorId, placement.position, placement.rotation, { materials: mats, elevation: placement.elevation });
      useStatusStore.getState().setMessage(`“${saved.name}” is opgeslagen en tegen de muur geplaatst.`);
    } else useStatusStore.getState().setMessage(`“${saved.name}” is opgeslagen in je productbibliotheek${ctx?.furnitureId ? ' en bijgewerkt in het project' : ''}.`);
    close();
  };

  const views: ViewKind[] = ['front', 'side', 'top'];
  const chain =
    design.mode === 'configurator' && design.config?.kind === 'cabinet'
      ? design.config.modules.reduce<number[]>((acc, m) => [...acc, r4(acc[acc.length - 1] + m.width)], [-cabinetWidth(design.config) / 2])
      : undefined;
  const size = parts.length ? designBounds(parts) : null;
  const one = selParts.length === 1 ? selParts[0] : null;
  const rows = cutList(parts);
  const label = CONFIGURATORS.find((c) => c.id === design.configurator)?.label ?? 'Vrije meubelbouw';

  const exportCsv = () => {
    const lines = [['Aantal', 'Onderdeel', 'Vorm', 'Maten (mm)', 'Materiaal', 'Nerf'].join(';')];
    for (const r of rows) lines.push([r.count, r.name, SHAPE_LABELS[r.shape], r.dims.map((d) => Math.round(d * 1000)).join(' × '), options.find((m) => m.id === r.materialId)?.name ?? 'kleur', r.grain === 'vertical' ? 'verticaal' : 'horizontaal'].join(';'));
    lines.push('');
    lines.push('Ontwerpindicatie uit Interior Studio, geen gecontroleerde productietekening. Controleer maten en constructie met de maker.');
    downloadBlob(new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }), `${name || 'maatwerk'} onderdelenlijst.csv`);
  };

  const partProps = (p: CustomPart) => {
    const b = bbox(p);
    const set = (patch: Partial<CustomPart>) => updateParts([p.id], (x) => ({ ...x, ...patch }));
    return (
      <>
        <div className="field-row"><label>Naam</label><input className="input text" aria-label="Naam onderdeel" value={p.name} onChange={(e) => set({ name: e.target.value })} /></div>
        <div className="field-row"><label>Vorm</label><span className="readonly-value">{SHAPE_LABELS[p.shape]}</span></div>
        <h4>Maten</h4>
        {p.shape !== 'extrude' && (
          <>
            <div className="field-row"><label>Breedte</label><LengthInput ariaLabel="Breedte onderdeel" value={p.size[0]} min={0.001} max={20} onCommit={(v) => set({ size: [v, p.size[1], p.shape === 'cylinder' && p.size[0] === p.size[2] ? v : p.size[2]] })} /></div>
            <div className="field-row"><label>Diepte</label><LengthInput ariaLabel="Diepte onderdeel" value={p.size[2]} min={0.001} max={20} onCommit={(v) => set({ size: [p.size[0], p.size[1], v] })} /></div>
          </>
        )}
        <div className="field-row"><label>Hoogte</label><LengthInput ariaLabel="Hoogte onderdeel" value={p.size[1]} min={0.001} max={20} onCommit={(v) => set({ size: [p.size[0], v, p.size[2]], position: [p.position[0], r4(p.position[1] - p.size[1] / 2 + v / 2), p.position[2]] })} /></div>
        {(p.shape === 'rounded' || p.shape === 'extrude') && (
          <div className="field-row"><label>{p.shape === 'rounded' ? 'Hoekradius' : 'Afronding'}</label><LengthInput ariaLabel="Radius" value={p.radius} min={0} max={0.5} onCommit={(radius) => set({ radius })} /></div>
        )}
        {p.shape === 'extrude' && (
          <>
            <h4>Grondvlak <InfoTip text="Punten (x, z) rond het middelpunt van het onderdeel. De vorm mag niet zichzelf kruisen." /></h4>
            {p.polygon.map(([x, z], i) => (
              <div key={i} className="field-pair labeled">
                <div className="axis"><span>{i + 1} x</span><LengthInput ariaLabel={`Punt ${i + 1} x`} value={x} min={-10} max={10} onCommit={(v) => set({ polygon: p.polygon.map((q, j) => (j === i ? [v, q[1]] : q)) })} /></div>
                <div className="axis"><span>z</span><LengthInput ariaLabel={`Punt ${i + 1} z`} value={z} min={-10} max={10} onCommit={(v) => set({ polygon: p.polygon.map((q, j) => (j === i ? [q[0], v] : q)) })} /></div>
              </div>
            ))}
            <div className="button-row left">
              <button type="button" className="btn small" onClick={() => set({ polygon: [...p.polygon, [p.polygon[p.polygon.length - 1][0] + 0.1, p.polygon[p.polygon.length - 1][1]]] })}>Punt toevoegen</button>
              <button type="button" className="btn small" disabled={p.polygon.length <= 3} onClick={() => set({ polygon: p.polygon.slice(0, -1) })}>Laatste punt weg</button>
            </div>
          </>
        )}
        <h4>Positie</h4>
        <div className="field-row"><label>Midden x</label><LengthInput ariaLabel="Positie x" value={p.position[0]} min={-20} max={20} onCommit={(v) => set({ position: [v, p.position[1], p.position[2]] })} /></div>
        <div className="field-row"><label>Midden z</label><LengthInput ariaLabel="Positie z" value={p.position[2]} min={-20} max={20} onCommit={(v) => set({ position: [p.position[0], p.position[1], v] })} /></div>
        <div className="field-row"><label>Onderkant</label><LengthInput ariaLabel="Onderkant boven vloer" value={r4(b.min[1])} min={-5} max={10} onCommit={(v) => set({ position: [p.position[0], r4(v + p.size[1] / 2), p.position[2]] })} /></div>
        <div className="field-row"><label>Draaiing</label><ValueInput ariaLabel="Draaiing in graden" value={p.rotationY} format={deg} parse={parseDeg} suffix="°" onCommit={(rotationY) => set({ rotationY })} /></div>
        <label className="check small"><input type="checkbox" checked={p.mirror} onChange={(e) => set({ mirror: e.target.checked })} /> Gespiegeld</label>
      </>
    );
  };

  const materialFor = (ids: string[], current: CustomPart) => {
    const setOverride = (patch: { materialId?: string | null; color?: string; grain?: Grain }) => {
      if (free) updateParts(ids, (p) => ({ ...p, ...patch }));
      else setDesign({ ...design, partOverrides: Object.fromEntries([...Object.entries(design.partOverrides), ...ids.map((id) => [id, { ...design.partOverrides[id], ...patch }])]) });
    };
    return (
      <>
        <div className="field-row"><label>Materiaal</label><MaterialSelect label="Materiaal onderdeel" value={current.materialId} options={options} onChange={(materialId) => setOverride({ materialId })} /></div>
        <div className="field-row"><label>Kleur</label><input type="color" className="color-input" aria-label="Kleur onderdeel" value={current.color} onChange={(e) => setOverride({ color: e.target.value })} /></div>
        <div className="field-row">
          <label data-tip="Richting van de houtnerf (of het patroon) op dit onderdeel">Nerfrichting</label>
          <div className="segmented small">
            {(['horizontal', 'vertical'] as Grain[]).map((g) => (
              <button key={g} type="button" aria-pressed={current.grain === g} onClick={() => setOverride({ grain: g })}>
                {g === 'horizontal' ? 'Horizontaal' : 'Verticaal'}
              </button>
            ))}
          </div>
        </div>
        {!free && ids.some((id) => design.partOverrides[id]) && (
          <button type="button" className="btn small" onClick={() => setDesign({ ...design, partOverrides: Object.fromEntries(Object.entries(design.partOverrides).filter(([k]) => !ids.includes(k))) })}>
            Terug naar het materiaal van de rol
          </button>
        )}
      </>
    );
  };

  return (
    <div className="dialog-backdrop" role="dialog" aria-modal="true" aria-label="Maatwerkeditor">
      <div className="custom-editor">
        <header className="ce-header">
          <strong>Maatwerkeditor</strong>
          <span className="muted">{label}</span>
          <input className="input text" aria-label="Naam ontwerp" value={name} onChange={(e) => setName(e.target.value)} placeholder="Naam van het ontwerp" />
          {size && (
            <span className="muted small">
              {formatLength(size.max[0] - size.min[0], unit, false)} × {formatLength(size.max[2] - size.min[2], unit, false)} × {formatLength(size.max[1] - size.min[1], unit)} (b × d × h)
            </span>
          )}
          <span className="spacer" />
          <IconButton tip="Ongedaan maken" disabled={!past.length} onClick={undo}><Undo2 size={15} /></IconButton>
          <IconButton tip="Opnieuw" disabled={!future.length} onClick={redo}><Redo2 size={15} /></IconButton>
          {!free && (
            <button type="button" className="btn small" onClick={() => (setDesign(detachDesign(design)), setSelected([]))} data-tip={'Losmaken: alle onderdelen worden vrij bewerkbaar.\nDe configurator-instellingen vervallen.'}>
              <Unlink size={13} /> Losmaken
            </button>
          )}
          <IconButton tip="Sluiten zonder opslaan" onClick={close}><X size={15} /></IconButton>
        </header>
        <div className="ce-body">
          <aside className="ce-left">
            {around && wallCtx && (
              <div className="cfg around">
                <h4>Rondom de opening <InfoTip text="Op basis van de werkelijke wandzijde. Begin en eind gemeten vanaf de linkerhoek van de wand (gezien vanuit de kamer)." /></h4>
                <p className="muted small">{wallCtx.face.name} · {formatLength(wallCtx.face.length, unit)} breed · {formatLength(wallCtx.face.height, unit)} hoog</p>
                <div className="field-row"><label>Vanaf links</label><LengthInput ariaLabel="Kast begint op" value={around.start} min={0} max={wallCtx.face.length} onCommit={(start) => applyAround({ ...around, start })} /></div>
                <div className="field-row"><label>Tot</label><LengthInput ariaLabel="Kast eindigt op" value={around.end} min={0} max={wallCtx.face.length} onCommit={(end) => applyAround({ ...around, end })} /></div>
                <div className="button-row left"><button type="button" className="btn small" onClick={() => applyAround({ ...around, start: 0, end: wallCtx.face.length })}>Hele wand</button></div>
                <div className="field-row"><label>Hoogte</label><LengthInput ariaLabel="Kasthoogte" value={around.height} min={0.5} max={wallCtx.face.height} onCommit={(height) => applyAround({ ...around, height })} /></div>
                <div className="button-row left"><button type="button" className="btn small" onClick={() => applyAround({ ...around, height: Math.min(wallCtx.floor.height, wallCtx.face.height) })}>Tot het plafond</button></div>
                <div className="field-row"><label>Diepte</label><LengthInput ariaLabel="Kastdiepte" value={around.depth} min={0.1} max={1.2} onCommit={(depth) => applyAround({ ...around, depth })} /></div>
                <div className="field-row"><label>Diepte boven</label><LengthInput ariaLabel="Diepte boven de opening" value={around.upperDepth} min={0.1} max={1.2} onCommit={(upperDepth) => applyAround({ ...around, upperDepth })} /></div>
                <div className="field-row"><label>Speling kozijn</label><LengthInput ariaLabel="Speling rond het kozijn" value={around.clearance} min={0} max={0.3} onCommit={(clearance) => applyAround({ ...around, clearance })} /></div>
                <div className="field-row"><label>Max. module</label><LengthInput ariaLabel="Maximale modulebreedte" value={around.maxModule} min={0.2} max={1.5} onCommit={(maxModule) => applyAround({ ...around, maxModule })} /></div>
                {aroundWarnings.map((w) => <p key={w} className="warn-note small">{w}</p>)}
                <p className="muted small">Een wijziging hier berekent de modules opnieuw.</p>
              </div>
            )}
            {!free && design.config?.kind === 'cabinet' && <CabinetPanel config={design.config} onChange={setConfig} selectedModule={selectedModule} onSelectModule={setSelectedModule} />}
            {!free && design.config?.kind === 'shelves' && <ShelfPanel config={design.config} onChange={setConfig} />}
            {free && (
              <div className="cfg">
                <h4>Onderdeel toevoegen</h4>
                <div className="shape-grid">
                  {([['box', <Box size={16} key="b" />], ['panel', <RectangleHorizontal size={16} key="p" />], ['cylinder', <Circle size={16} key="c" />], ['rounded', <Square size={16} key="r" />], ['extrude', <Hexagon size={16} key="e" />]] as [PartShape, React.ReactNode][]).map(([s, icon]) => (
                    <button key={s} type="button" className="btn small" onClick={() => addPart(s)}>{icon} {SHAPE_LABELS[s]}</button>
                  ))}
                </div>
                <h4>Onderdelen ({design.parts.length})</h4>
                <ul className="part-list">
                  {design.parts.map((p) => (
                    <li key={p.id}>
                      <button type="button" aria-selected={selected.includes(p.id)} onClick={(e) => select(p.id, e.shiftKey || e.metaKey)}>
                        <span className="swatch-dot" style={{ background: colorOf(p) }} /> {p.name}
                        {p.groupId && <span className="badge">groep</span>}
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="muted small">Shift of ⌘ + klik selecteert meerdere onderdelen.</p>
              </div>
            )}
          </aside>
          <main className="ce-views">
            <div className="ce-view three">
              <span className="ce-view-label">3D</span>
              <Preview3D parts={parts} selected={selected} onSelect={select} />
            </div>
            {views.map((v) => (
              <div key={v} className="ce-view">
                <span className="ce-view-label">{VIEW_LABELS[v]}</span>
                <OrthoView view={v} parts={parts} selected={selected} onSelect={select} colorOf={colorOf} unit={unit} chain={v === 'front' ? chain : undefined} />
              </div>
            ))}
          </main>
          <aside className="ce-right">
            <div className="tabs" role="tablist">
              {([['props', 'Eigenschappen'], ['materials', 'Materialen'], ['cutlist', `Onderdelen (${parts.length})`]] as const).map(([id, l]) => (
                <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{l}</button>
              ))}
            </div>
            {tab === 'props' && (
              <div className="ce-props">
                {free && selParts.length > 0 && (
                  <div className="button-row left wrap">
                    <IconButton tip="Dupliceren" onClick={duplicate}><Copy size={14} /></IconButton>
                    <IconButton tip="Kwartslag draaien" onClick={rotate90}><RotateCw size={14} /></IconButton>
                    <IconButton tip="Spiegelen (links-rechts)" onClick={mirror}><FlipHorizontal2 size={14} /></IconButton>
                    <IconButton tip="Groeperen" disabled={selParts.length < 2} onClick={group}><Group size={14} /></IconButton>
                    <IconButton tip="Groep opheffen" disabled={!selParts.some((p) => p.groupId)} onClick={ungroup}><Ungroup size={14} /></IconButton>
                    <IconButton tip="Verwijderen" onClick={remove}><Trash2 size={14} /></IconButton>
                  </div>
                )}
                {free && selParts.length > 1 && (
                  <>
                    <h4>Uitlijnen op het eerste onderdeel</h4>
                    <div className="button-row left wrap">
                      <IconButton tip="Links" onClick={() => align(0, 'min')}><AlignStartVertical size={14} /></IconButton>
                      <IconButton tip="Midden (breedte)" onClick={() => align(0, 'mid')}><AlignCenterHorizontal size={14} /></IconButton>
                      <IconButton tip="Rechts" onClick={() => align(0, 'max')}><AlignEndVertical size={14} /></IconButton>
                      <IconButton tip="Onderkant" onClick={() => align(1, 'min')}><AlignEndHorizontal size={14} /></IconButton>
                      <IconButton tip="Bovenkant" onClick={() => align(1, 'max')}><AlignStartHorizontal size={14} /></IconButton>
                      <button type="button" className="btn small" onClick={() => align(2, 'min')}>Achterkant</button>
                      <button type="button" className="btn small" onClick={() => align(2, 'max')}>Voorkant</button>
                    </div>
                    <h4>Selectie verplaatsen</h4>
                    {(['x', 'y', 'z'] as const).map((ax, i) => (
                      <div className="field-row" key={ax}>
                        <label>{ax === 'y' ? 'Omhoog' : ax === 'x' ? 'Naar rechts' : 'Naar voren'}</label>
                        <LengthInput ariaLabel={`Selectie verplaatsen ${ax}`} value={0} min={-10} max={10} onCommit={(d) => updateParts(selected, (p) => { const pos = [...p.position] as [number, number, number]; pos[i] = r4(pos[i] + d); return { ...p, position: pos }; })} />
                      </div>
                    ))}
                  </>
                )}
                {free && one && partProps(one)}
                {!free && one && (
                  <>
                    <h4>{one.name}</h4>
                    <p className="muted small">{SHAPE_LABELS[one.shape]} · {formatLength(one.size[0], unit, false)} × {formatLength(one.size[1], unit, false)} × {formatLength(one.size[2], unit)}. Maten volgen uit de configurator. Losmaken maakt ieder onderdeel vrij bewerkbaar.</p>
                  </>
                )}
                {!selParts.length && <p className="muted small">{free ? 'Selecteer een onderdeel in een aanzicht of in de lijst.' : 'Klik op een onderdeel in een aanzicht om het materiaal per onderdeel aan te passen. De maten stel je links in.'}</p>}
                {conflicts.length > 0 && (
                  <div className="conflicts">
                    <h4>Controle</h4>
                    {conflicts.map((c) => <p key={c} className="warn-note small">{c}</p>)}
                  </div>
                )}
                {placement && !conflicts.length && <p className="ok small">Geen botsingen met muren, openingen of meubels.</p>}
              </div>
            )}
            {tab === 'materials' && (
              <div className="ce-props">
                {!free && (
                  <>
                    <h4>Per rol <InfoTip text="Alle onderdelen met dezelfde rol (bijv. alle fronten) krijgen dit materiaal. De werkelijke textuurschaal blijft behouden." /></h4>
                    {PART_ROLES.filter((r) => parts.some((p) => p.role === r.id)).map((r) => (
                      <div className="field-row" key={r.id}>
                        <label>{r.label}</label>
                        <MaterialSelect label={`Materiaal ${r.label}`} value={design.roleMaterials[r.id]} options={options} onChange={(id) => setDesign({ ...design, roleMaterials: { ...design.roleMaterials, [r.id as PartRole]: id } })} />
                      </div>
                    ))}
                  </>
                )}
                <h4>{selParts.length ? (selParts.length === 1 ? selParts[0].name : `${selParts.length} onderdelen`) : 'Onderdeel'}</h4>
                {selParts.length ? materialFor(selParts.map((p) => p.id), selParts[0]) : <p className="muted small">Selecteer een onderdeel voor een eigen materiaal, kleur of nerfrichting.</p>}
                {!options.length && <p className="muted small">Je materialenbibliotheek is nog leeg. Voeg materialen toe onder Materialen.</p>}
              </div>
            )}
            {tab === 'cutlist' && (
              <div className="ce-props">
                <p className="note small">Ontwerpindicatie, geen gecontroleerde productietekening. Maten zijn buitenmaten van de onderdelen zoals getekend; verbindingen, kantenband en zaagverlies zijn niet meegerekend.</p>
                <table className="calc-table small">
                  <thead><tr><td>#</td><td>Onderdeel</td><td>Maten (mm)</td><td>Materiaal</td></tr></thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <tr key={i}>
                        <td>{r.count}×</td>
                        <td>{r.name}</td>
                        <td className="num">{r.shape === 'cylinder' ? `Ø ${Math.round(r.dims[0] * 1000)} × ${Math.round(r.dims[1] * 1000)}` : r.dims.map((d) => Math.round(d * 1000)).join(' × ')}</td>
                        <td>{options.find((m) => m.id === r.materialId)?.name ?? 'kleur'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <button type="button" className="btn small" onClick={exportCsv}><Download size={12} /> Als CSV downloaden</button>
              </div>
            )}
          </aside>
        </div>
        <footer className="ce-footer">
          <span className="muted small">
            {session.context?.furnitureId
              ? session.context.scope === 'single'
                ? 'Alleen dit geplaatste exemplaar krijgt het aangepaste ontwerp.'
                : 'Alle geplaatste exemplaren van dit ontwerp worden bijgewerkt.'
              : 'Het ontwerp wordt een product in je bibliotheek en is daarna overal te plaatsen.'}
          </span>
          <div className="button-row">
            <button type="button" className="btn" onClick={close}>Annuleren</button>
            <button type="button" className={`btn${placement && !session.context?.furnitureId ? '' : ' primary'}`} onClick={() => void save(false)}>
              {session.context?.furnitureId ? 'Opslaan' : 'Opslaan in bibliotheek'}
            </button>
            {placement && !session.context?.furnitureId && (
              <button type="button" className="btn primary" onClick={() => void save(true)}>Opslaan en tegen de muur plaatsen</button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}

/** Opent de editor voor een nieuw ontwerp, eventueel tegen een wandzijde of rondom een opening. */
export function openNewDesign(type: CustomDesign['configurator'], context?: { wall?: { wallId: string; side: 'left' | 'right'; openingId?: string } }) {
  const proj = useProjectStore.getState().project;
  const floorId = useUiStore.getState().activeFloorId ?? proj.floors[0].id;
  const floor = proj.floors.find((f) => f.id === floorId) ?? proj.floors[0];
  void import('../../model/custom').then(({ newDesign }) => {
    useCustomEditorStore.getState().open({
      product: null,
      design: newDesign(type, floor.height),
      name: CONFIGURATORS.find((c) => c.id === type)?.label ?? 'Eigen meubel',
      context: { floorId: floor.id, ...context },
    });
  });
}
