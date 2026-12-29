import { useMemo } from 'react';
import { AlertTriangle, ExternalLink, Lock, RefreshCw, RotateCw, Unlock } from 'lucide-react';
import { clearances, footprintCorners, footprintOf, snapToWall } from '../core/furniture';
import { formatLength, formatNumber } from '../core/units';
import { computeWallGeometries } from '../core/walls';
import { LIMITS } from '../model/limits';
import { categoryLabel, MODEL_SOURCE_LABELS } from '../model/product';
import type { FurnitureElement, OpeningElement, SlotOverride, WallElement } from '../model/types';
import { useLibraryStore } from '../store/libraryStore';
import { useProjectStore } from '../store/projectStore';
import { useUiStore } from '../store/uiStore';
import { FinishEditor } from './material/FinishEditor';
import { editDesign } from './custom/customActions';
import { designConflicts, furnitureOpeningConflicts } from '../core/customPlacement';
import { faceSurface } from '../core/surfaces';
import { placedParts, PART_ROLES } from '../model/custom';
import { materialCategoryLabel } from '../model/materials';
import { useMaterialStore } from '../store/materialStore';
import { InfoTip } from './InfoTip';
import { LengthInput } from './LengthInput';
import { ValueInput } from './ValueInput';
import { computeOverlaps } from '../viewport/FurnitureOverlays';
import { SourceBadge } from './LibraryPanel';
import type { FloorScene } from '../viewport/sceneData';

const toDeg = (r: number) => (r * 180) / Math.PI;
const formatDegrees = (r: number) => formatNumber(((toDeg(r) % 360) + 360) % 360, 1);
const parseDegrees = (text: string) => {
  const v = Number(text.replace(',', '.').replace('°', '').trim());
  return !Number.isFinite(v) || text.trim() === '' ? null : (v * Math.PI) / 180;
};

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="field-row">
      <label>{label}</label>
      {children}
    </div>
  );
}

export function FurnitureProperties({ furniture: f }: { furniture: FurnitureElement }) {
  const project = useProjectStore((s) => s.project);
  const update = useProjectStore((s) => s.updateElement);
  const overlapWarnings = useUiStore((s) => s.overlapWarnings);
  const unit = project.settings.displayUnit;
  const product = project.products.find((p) => p.id === f.productId);
  const selectedSlot = useUiStore((st) => st.selectedSlot);
  const libraryVersion = useLibraryStore((s) => s.products.find((p) => p.id === f.productId));
  const patch = (p: Partial<FurnitureElement>, label: string) => update(f.id, p, `${f.name}: ${label}`);

  const floorData = useMemo(() => {
    const onFloor = project.elements.filter((e) => e.floorId === f.floorId);
    const walls = onFloor.filter((e): e is WallElement => e.type === 'wall');
    const openings = onFloor.filter((e): e is OpeningElement => e.type === 'opening');
    const geometries = computeWallGeometries(walls, openings);
    const floor = project.floors.find((x) => x.id === f.floorId)!;
    const scene: FloorScene = { floor, elements: onFloor, walls, openings, areas: [], geometries, snapPoints: [], faces: [], finishes: new Map() };
    const others = onFloor.filter((e): e is FurnitureElement => e.type === 'furniture' && e.id !== f.id && e.height >= 0.03).map((o) => footprintCorners(footprintOf(o)));
    const faces = [...geometries.values()].flatMap((g) => [faceSurface(g, 'left'), faceSurface(g, 'right')]);
    const prod = project.products.find((p) => p.id === f.productId);
    // Staat het meubel (per onderdeel bij maatwerk) voor een raam, deur of doorgang?
    const blocking =
      prod?.model?.kind === 'custom'
        ? designConflicts(placedParts(prod.model.design), { position: f.position, rotation: f.rotation, elevation: f.elevation }, { faces, walls: [], furniture: [], floorHeight: floor.height }).filter((m) => m.includes('opening') || m.includes('verdieping'))
        : furnitureOpeningConflicts(f, faces);
    return { geometries, blocking, overlaps: computeOverlaps(scene).get(f.id) ?? [], clear: clearances(f, [...geometries.values()].map((g) => g.footprint), others, 6) };
  }, [project.elements, project.floors, f]);

  const setSize = (key: 'width' | 'depth' | 'height', value: number) => patch({ [key]: value } as Partial<FurnitureElement>, key === 'width' ? 'breedte' : key === 'depth' ? 'diepte' : 'hoogte');
  const newer = libraryVersion && product && libraryVersion.updatedAt > product.updatedAt;
  const sameDesign = project.elements.filter((e) => e.type === 'furniture' && e.productId === f.productId).length;

  return (
    <>
      {product && (
        <div className="section">
          <div className="product-head">
            <SourceBadge product={product} />
            <span className="muted small">{categoryLabel(product.category)}</span>
          </div>
          {product.modelSource === 'simplified' && <p className="muted small">{MODEL_SOURCE_LABELS.simplified.note}.</p>}
          {product.model?.kind === 'custom' && (
            <div className="button-row left wrap">
              <button type="button" className="btn small primary" onClick={() => editDesign(product, f.id, 'all')} data-tip={sameDesign > 1 ? `Alle ${sameDesign} exemplaren van dit ontwerp veranderen mee` : 'Ontwerp bewerken'}>
                Ontwerp bewerken{sameDesign > 1 ? ` (alle ${sameDesign})` : ''}
              </button>
              {sameDesign > 1 && (
                <button type="button" className="btn small" onClick={() => editDesign(product, f.id, 'single')} data-tip="Maakt een eigen variant voor alleen dit exemplaar">
                  Alleen dit exemplaar
                </button>
              )}
            </div>
          )}
          <Row label="Product">
            <span className="readonly-value small">{[product.brand, product.name].filter(Boolean).join(' · ')}</span>
          </Row>
          {product.price !== null && (
            <Row label="Prijs">
              <span className="readonly-value">€ {formatNumber(product.price, 2)}</span>
            </Row>
          )}
          {product.url && (
            <Row label="Webshop">
              <a className="link-btn small" href={product.url} target="_blank" rel="noreferrer">
                {product.shop || 'Openen'} <ExternalLink size={11} />
              </a>
            </Row>
          )}
          {newer && (
            <button type="button" className="btn small wide" onClick={() => useProjectStore.getState().syncProduct(libraryVersion!)}>
              <RefreshCw size={13} /> Bijwerken uit bibliotheek
            </button>
          )}
        </div>
      )}

      {overlapWarnings && floorData.blocking.length > 0 && (
        <div className="section">
          {floorData.blocking.slice(0, 4).map((m) => (
            <p key={m} className="warn-note small"><AlertTriangle size={13} /> {m}</p>
          ))}
        </div>
      )}
      {overlapWarnings && floorData.overlaps.length > 0 && (
        <div className="warn-box">
          <AlertTriangle size={14} /> Overlapt met {floorData.overlaps.join(', ')}.
        </div>
      )}

      <div className="section">
        <h3 className="section-title">
          Afmetingen
          <InfoTip text="Standaard de echte productmaten. Ontgrendel alleen als je bewust wilt afwijken; dan wordt het model mee vervormd." />
        </h3>
        {(['width', 'depth', 'height'] as const).map((k) => (
          <Row key={k} label={k === 'width' ? 'Breedte' : k === 'depth' ? 'Diepte' : 'Hoogte'}>
            {f.sizeLocked ? <span className="readonly-value">{formatLength(f[k], unit)}</span> : <LengthInput ariaLabel={k} value={f[k]} min={0.01} max={LIMITS.maxSize} onCommit={(v) => setSize(k, v)} />}
          </Row>
        ))}
        <button
          type="button"
          className="btn small wide"
          onClick={() => {
            if (f.sizeLocked) patch({ sizeLocked: false }, 'maten ontgrendelen');
            else if (product?.width && product.depth && product.height) patch({ sizeLocked: true, width: product.width, depth: product.depth, height: product.height }, 'productmaten herstellen');
          }}
        >
          {f.sizeLocked ? <Unlock size={13} /> : <Lock size={13} />} {f.sizeLocked ? 'Afwijkende maten toestaan' : 'Terug naar productmaten'}
        </button>
        <AiLockToggle id={f.id} />
      </div>

      <div className="section">
        <h3 className="section-title">Positie</h3>
        <div className="field-pair">
          {(['x', 'z'] as const).map((axis) => (
            <div className="axis" key={axis}>
              <span>{axis.toUpperCase()}</span>
              <LengthInput ariaLabel={`Positie ${axis.toUpperCase()}`} value={f.position[axis]} min={-LIMITS.maxCoordinate} max={LIMITS.maxCoordinate} onCommit={(v) => patch({ position: { ...f.position, [axis]: v } }, `positie ${axis}`)} />
            </div>
          ))}
        </div>
        <Row label="Boven vloer">
          <LengthInput ariaLabel="Hoogte boven vloer" value={f.elevation} min={0} max={20} onCommit={(elevation) => patch({ elevation }, 'hoogte boven vloer')} />
        </Row>
        <Row label="Rotatie">
          <ValueInput ariaLabel="Rotatie" value={f.rotation} format={formatDegrees} parse={parseDegrees} step={Math.PI / 180} suffix="°" onCommit={(rotation) => patch({ rotation }, 'rotatie')} />
        </Row>
        <div className="button-row">
          <button type="button" className="btn small" data-tip="Draai 90° (toets ])" onClick={() => patch({ rotation: f.rotation - Math.PI / 2 }, 'draaien')}>
            <RotateCw size={13} /> 90°
          </button>
          <button
            type="button"
            className="btn small"
            data-tip="Zet de achterkant strak tegen de dichtstbijzijnde muur"
            onClick={() => {
              const s = snapToWall(f.position, f.rotation, f.width, f.depth, [...floorData.geometries.values()], 1.5);
              if (s) patch({ position: s.position, rotation: s.rotation }, 'tegen muur');
            }}
          >
            Tegen muur
          </button>
        </div>
      </div>

      {floorData.clear.length > 0 && (
        <div className="section">
          <h3 className="section-title">
            Vrije ruimte
            <InfoTip text="Afstand vanaf iedere zijde tot de dichtstbijzijnde muur of het dichtstbijzijnde meubel, haaks gemeten vanaf het midden van die zijde." />
          </h3>
          {floorData.clear.map((c) => (
            <Row key={c.direction} label={c.direction[0].toUpperCase() + c.direction.slice(1)}>
              <span className="readonly-value">
                {formatLength(c.distance, unit)} <span className="muted small">tot {c.target}</span>
              </span>
            </Row>
          ))}
        </div>
      )}

      {product?.model?.kind === 'custom' && <CustomPartsSection furniture={f} />}
      {product && product.model?.kind !== 'custom' && product.slots.length > 0 && (
        <div className="section">
          <h3 className="section-title">
            Onderdelen
            <InfoTip text="Ieder onderdeel kan een eigen materiaal krijgen. Dat geldt alleen voor dit exemplaar: andere exemplaren van hetzelfde product veranderen niet mee. In Materialen kies je in 3D een onderdeel door erop te klikken." />
          </h3>
          {product.slots.map((s) => (
            <SlotEditor key={s.id} furniture={f} slot={s} file={product.model?.kind === 'file'} selected={selectedSlot === s.id} patch={patch} />
          ))}
        </div>
      )}
    </>
  );
}

/**
 * Maatwerk heeft veel onderdelen: materiaal per rol (alle fronten, het korpus …) voor dit
 * exemplaar, plus het in 3D aangeklikte onderdeel apart.
 */
function CustomPartsSection({ furniture: f }: { furniture: FurnitureElement }) {
  const project = useProjectStore((s) => s.project);
  const library = useMaterialStore((s) => s.materials);
  const selectedSlot = useUiStore((s) => s.selectedSlot);
  const product = project.products.find((p) => p.id === f.productId);
  if (product?.model?.kind !== 'custom') return null;
  const parts = placedParts(product.model.design);
  const options = [...new Map([...project.materials, ...library].map((m) => [m.id, m])).values()].filter((m) => m.category !== 'wallpaper' && m.category !== 'mural');
  const byRole = PART_ROLES.filter((r) => parts.some((p) => p.role === r.id));
  const slotPart = parts.find((p) => p.id === selectedSlot);
  const valueFor = (role: string) => {
    const ids = parts.filter((p) => p.role === role).map((p) => f.slotOverrides[p.id]?.materialId ?? p.materialId ?? null);
    return ids.every((x) => x === ids[0]) ? ids[0] ?? '' : 'gemengd';
  };
  return (
    <div className="section">
      <h3 className="section-title">
        Materialen van dit exemplaar
        <InfoTip text="Geldt alleen voor dit geplaatste exemplaar; het ontwerp en andere exemplaren veranderen niet. Klik in Materialen in 3D op een onderdeel om alleen dat onderdeel aan te passen." />
      </h3>
      {byRole.map((r) => (
        <div className="field-row" key={r.id}>
          <label>{r.label}</label>
          <select
            className="mini-select"
            aria-label={`Materiaal ${r.label} van dit exemplaar`}
            value={valueFor(r.id)}
            onChange={(e) => {
              const m = options.find((x) => x.id === e.target.value) ?? null;
              useProjectStore.getState().applyMaterialMany(parts.filter((p) => p.role === r.id).map((p) => ({ kind: 'slot' as const, furnitureId: f.id, slot: p.id })), m, `${f.name}: ${r.label.toLowerCase()}`);
            }}
          >
            <option value="">Kleur (geen materiaal)</option>
            {valueFor(r.id) === 'gemengd' && <option value="gemengd">Verschillende materialen</option>}
            {options.map((m) => (
              <option key={m.id} value={m.id}>{materialCategoryLabel(m.category)} · {m.name}</option>
            ))}
          </select>
        </div>
      ))}
      {slotPart && (
        <>
          <h4 className="sub-title">{slotPart.name}</h4>
          <FinishEditor target={{ kind: 'slot', furnitureId: f.id, slot: slotPart.id }} compact />
        </>
      )}
      <p className="muted small">{parts.length} onderdelen. Maten en indeling wijzig je met “Ontwerp bewerken”.</p>
    </div>
  );
}

const GLOSS_PRESETS: { label: string; roughness: number | undefined }[] = [
  { label: 'Origineel', roughness: undefined },
  { label: 'Mat', roughness: 0.9 },
  { label: 'Zijdemat', roughness: 0.65 },
  { label: 'Zijdeglans', roughness: 0.4 },
  { label: 'Hoogglans', roughness: 0.12 },
];

/**
 * Eén materiaalslot van één exemplaar. Standaard het originele productmateriaal; aanpassingen
 * (kleur, glans, ruwheid, ander materiaal) gelden alleen voor dit exemplaar en dit slot.
 */
function SlotEditor({ furniture: f, slot, file, selected, patch }: { furniture: FurnitureElement; slot: { id: string; name: string; color: string }; file: boolean; selected: boolean; patch: (p: Partial<FurnitureElement>, label: string) => void }) {
  const o = f.slotOverrides[slot.id] ?? {};
  const changed = Object.values(o).some((v) => v !== undefined && v !== null);
  const set = (next: SlotOverride, label: string) => {
    const clean = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) as SlotOverride;
    const all = { ...f.slotOverrides };
    if (Object.keys(clean).length) all[slot.id] = clean;
    else delete all[slot.id];
    patch({ slotOverrides: all }, `${slot.name}: ${label}`);
  };
  const gloss = GLOSS_PRESETS.find((g) => g.roughness === o.roughness)?.label ?? (o.roughness !== undefined ? 'Eigen' : 'Origineel');
  return (
    <div className={`slot-block${selected ? ' selected' : ''}`}>
      <div className="slot-head">
        <strong>{slot.name}</strong>
        <span className={`badge${changed ? ' warn' : ''}`}>{changed ? 'aangepast' : 'origineel'}</span>
        {changed && (
          <button type="button" className="btn small" onClick={() => set({}, 'origineel materiaal hersteld')}>
            Origineel herstellen
          </button>
        )}
      </div>
      {!o.materialId && (
        <>
          <Row label="Kleur">
            <div className="color-fields">
              <input type="color" className="color-input" aria-label={`Kleur ${slot.name}`} value={o.color ?? slot.color} onChange={(e) => set({ ...o, color: e.target.value, keepTexture: o.keepTexture ?? true }, 'kleur')} />
              {o.color && <button type="button" className="btn small" onClick={() => set({ ...o, color: undefined, keepTexture: undefined }, 'originele kleur')}>Originele kleur</button>}
            </div>
          </Row>
          {file && o.color && (
            <label className="check small">
              <input type="checkbox" checked={o.keepTexture !== false} onChange={(e) => set({ ...o, keepTexture: e.target.checked }, e.target.checked ? 'textuur behouden' : 'textuur vervangen door kleur')} />
              Originele textuur behouden (kleur als tint)
            </label>
          )}
          {file && (
            <>
              <Row label="Glans">
                <select className="mini-select" aria-label={`Glans ${slot.name}`} value={gloss} onChange={(e) => set({ ...o, roughness: GLOSS_PRESETS.find((g) => g.label === e.target.value)?.roughness }, 'glans')}>
                  {GLOSS_PRESETS.map((g) => (
                    <option key={g.label}>{g.label}</option>
                  ))}
                  {gloss === 'Eigen' && <option>Eigen</option>}
                </select>
              </Row>
              <Row label="Ruwheid">
                <input type="range" min={0} max={1} step={0.01} value={o.roughness ?? 0.5} aria-label={`Ruwheid ${slot.name}`} onChange={(e) => set({ ...o, roughness: Number(e.target.value) }, 'ruwheid')} data-tip={o.roughness === undefined ? 'Origineel (uit het model)' : undefined} />
              </Row>
            </>
          )}
        </>
      )}
      <FinishEditor target={{ kind: 'slot', furnitureId: f.id, slot: slot.id }} compact />
    </div>
  );
}

/** Fase 8D: product vergrendelen voor de AI-ontwerper en de assistent. */
export function AiLockToggle({ id }: { id: string }) {
  const locked = useProjectStore((s) => (s.project.aiLocks?.elementIds ?? []).includes(id));
  return (
    <label className="check" data-testid="ai-lock">
      <input
        type="checkbox"
        checked={locked}
        onChange={(e) =>
          useProjectStore.getState().commit(e.target.checked ? 'Vergrendelen voor AI' : 'Ontgrendelen voor AI', (draft) => {
            const l = draft.aiLocks ?? { elementIds: [], surfaceKeys: [] };
            l.elementIds = e.target.checked ? [...new Set([...l.elementIds, id])] : l.elementIds.filter((x) => x !== id);
            draft.aiLocks = l;
          })
        }
      />{' '}
      Vergrendeld voor AI (niet verplaatsen, vervangen of verwijderen)
    </label>
  );
}
