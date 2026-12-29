import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, LayoutDashboard } from 'lucide-react';
import { materialUsage, placedProducts } from '../../core/planning';
import { extractPalette, hexToRgb, mergePalettes, type PaletteColor } from '../../core/palette';
import { createId } from '../../core/ids';
import { materialCategoryLabel, PRICE_UNIT_LABELS, type Material } from '../../model/materials';
import { newMoodboard } from '../../model/moodboard';
import { useProjectStore } from '../../store/projectStore';
import { useUiStore } from '../../store/uiStore';
import { assetPixels } from '../material/imageUtils';
import { AssetImg, defaultVariantId, Empty, euro, PageHeader, VariantSelect } from './common';

const cache = new Map<string, Promise<PaletteColor[]>>();

/** Gemeten kleuren uit een afbeelding (gecachet per bestand). */
export function measure(assetId: string, skipWhite: boolean): Promise<PaletteColor[]> {
  const key = `${assetId}:${skipWhite}`;
  let p = cache.get(key);
  if (!p) {
    p = assetPixels(assetId, 256)
      .then((px) => extractPalette(px, 5, { skipWhite }))
      .catch(() => []);
    cache.set(key, p);
  }
  return p;
}

export function useMeasured(assetId: string | null | undefined, skipWhite = false): PaletteColor[] | null {
  const [c, setC] = useState<PaletteColor[] | null>(null);
  useEffect(() => {
    let off = false;
    setC(null);
    if (assetId) void measure(assetId, skipWhite).then((r) => !off && setC(r));
    return () => {
      off = true;
    };
  }, [assetId, skipWhite]);
  return c;
}

const rgbText = (hex: string) => hexToRgb(hex).join(', ');

function materialSize(m: Material): string {
  if (m.layout && m.layout.width > 0) return `${Math.round(m.layout.length * 1000)} × ${Math.round(m.layout.width * 1000)} mm${m.layout.joint ? `, voeg ${Math.round(m.layout.joint * 1000)} mm` : ''}`;
  if (m.wallpaper?.rollWidth) return `rol ${Math.round(m.wallpaper.rollWidth * 100)} cm${m.wallpaper.rollLength ? ` × ${String(m.wallpaper.rollLength).replace('.', ',')} m` : ''}${m.wallpaper.patternRepeat ? `, rapport ${Math.round(m.wallpaper.patternRepeat * 100)} cm` : ''}`;
  if (m.texture?.width && m.texture.height) return `textuur ${Math.round(m.texture.width * 100)} × ${Math.round(m.texture.height * 100)} cm`;
  return '';
}

function MaterialRow({ m, usages, onColors }: { m: Material; usages: string[]; onColors: (id: string, c: PaletteColor[]) => void }) {
  const tex = m.texture?.assetId ?? m.layout?.variants[0]?.assetId ?? m.images.find((i) => i.role === 'texture' || i.role === 'swatch')?.assetId ?? null;
  const measured = useMeasured(tex);
  useEffect(() => {
    onColors(m.id, tex ? measured ?? [] : [{ hex: m.color, rgb: hexToRgb(m.color), weight: 1 }]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measured, tex, m.color, m.id]);
  const refs = m.paint?.colorRefs ?? [];
  return (
    <article className="pal-row" data-testid="palette-material">
      <div className="pal-swatch">{tex ? <AssetImg id={tex} alt={m.name} /> : <div className="pal-color" style={{ background: m.color }} />}</div>
      <div className="pal-info">
        <h4>{m.name}</h4>
        <p className="muted small">{[materialCategoryLabel(m.category), m.brand, m.manufacturer && m.manufacturer !== m.brand ? m.manufacturer : '', m.sku && `art. ${m.sku}`].filter(Boolean).join(' · ')}</p>
        <p className="small">{usages.join(' · ')}</p>
        <dl className="pal-facts">
          {materialSize(m) && (
            <>
              <dt>Afmetingen</dt>
              <dd>{materialSize(m)}</dd>
            </>
          )}
          <dt>Kleur</dt>
          <dd>
            {!tex && (
              <>
                {m.color.toUpperCase()} · RGB {rgbText(m.color)} <span className="muted">(opgegeven kleur)</span>
              </>
            )}
            {refs.map((r) => (
              <span key={r.system + r.code} className="code-chip">
                {r.system} {r.code}
              </span>
            ))}
            {tex && measured && (
              <span className="measured">
                {measured.slice(0, 4).map((c) => (
                  <span key={c.hex} className="mini-swatch" style={{ background: c.hex }} title={`${c.hex.toUpperCase()} · RGB ${c.rgb.join(', ')} · ${Math.round(c.weight * 100)}%`} />
                ))}
                <span className="muted small">gemeten uit de textuur</span>
              </span>
            )}
            {!refs.length && <span className="muted small"> geen RAL/NCS-code bekend</span>}
          </dd>
          <dt>Leverancier</dt>
          <dd>
            {m.shop || <span className="muted">onbekend</span>}
            {m.url && (
              <a href={m.url} target="_blank" rel="noreferrer" className="small">
                {' '}
                <ExternalLink size={11} /> productpagina
              </a>
            )}
          </dd>
          <dt>Prijs</dt>
          <dd>{m.price === null ? <span className="muted">onbekend</span> : `${euro(m.price)} ${PRICE_UNIT_LABELS[m.priceUnit]}`}</dd>
        </dl>
      </div>
    </article>
  );
}

function ProductColor({ id, name, onColors }: { id: string; name: string; onColors: (id: string, c: PaletteColor[]) => void }) {
  const measured = useMeasured(id, true);
  useEffect(() => {
    if (measured) onColors(`p:${id}`, measured.map((c) => ({ ...c, weight: c.weight * 0.6 })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measured, id]);
  return (
    <div className="pal-product" title={name}>
      <AssetImg id={id} alt={name} />
      <div className="mini-row">{measured?.slice(0, 4).map((c) => <span key={c.hex} className="mini-swatch" style={{ background: c.hex }} title={c.hex.toUpperCase()} />)}</div>
      <span className="small">{name}</span>
    </div>
  );
}

/** Materiaal- en kleurenpalet van een ruimte en variant, uit de werkelijk gebruikte materialen en productfoto's. */
export function PalettesPage() {
  const project = useProjectStore((s) => s.project);
  const [variantId, setVariantId] = useState(() => defaultVariantId(project));
  const vid = project.variants.some((v) => v.id === variantId) ? variantId : project.activeVariantId;
  const [room, setRoom] = useState('');
  const lines = useMemo(() => materialUsage(project, vid), [project, vid]);
  const products = useMemo(() => placedProducts(project, vid), [project, vid]);
  const rooms = [...new Map(lines.flatMap((l) => l.usages.map((u) => u.room)).concat(products.flatMap((p) => p.rooms)).map((r) => [r.id ?? r.name, r])).values()];
  const filtered = lines.filter((l) => !room || l.usages.some((u) => (u.room.id ?? u.room.name) === room));
  const prods = products.filter((p) => p.photoAssetId && (!room || p.rooms.some((r) => (r.id ?? r.name) === room)));
  const [colors, setColors] = useState<Record<string, PaletteColor[]>>({});
  const onColors = (id: string, c: PaletteColor[]) => setColors((s) => (JSON.stringify(s[id]) === JSON.stringify(c) ? s : { ...s, [id]: c }));
  const relevant = new Set([...filtered.map((l) => l.material.id), ...prods.map((p) => `p:${p.photoAssetId}`)]);
  const palette = mergePalettes(Object.entries(colors).filter(([k]) => relevant.has(k)).flatMap(([, c]) => c), 8);
  const variantName = project.variants.find((v) => v.id === vid)?.name ?? '';

  const toBoard = () => {
    const board = newMoodboard(createId('board'), `Palet ${variantName}${room ? ` · ${rooms.find((r) => (r.id ?? r.name) === room)?.name ?? ''}` : ''}`, vid, room || null);
    board.palette = palette.map((c) => ({ color: c.hex, label: c.hex.toUpperCase() }));
    const sw = 150;
    board.items = palette.map((c, i) => ({ id: createId('it'), kind: 'color' as const, x: 90 + i * (sw + 24), y: board.height - 260, w: sw, h: 190, rotation: 0, opacity: 1, locked: false, groupId: null, fill: c.hex, label: c.hex.toUpperCase(), radius: 4 }));
    useProjectStore.getState().saveMoodboard(board, [], 'Kleurpalet naar moodboard');
    useUiStore.getState().setOpenBoard(board.id);
  };

  return (
    <div className="pp">
      <PageHeader title="Materialen en kleuren" subtitle="Wat er werkelijk in het ontwerp gebruikt is. Kleuren zijn gemeten uit de texturen en productfoto's; RAL-, NCS- en fabrikantgegevens staan er alleen als ze bij het materiaal zijn ingevuld.">
        <VariantSelect value={vid} onChange={setVariantId} />
        <select value={room} onChange={(e) => setRoom(e.target.value)} aria-label="Ruimte">
          <option value="">Hele woning</option>
          {rooms.map((r) => (
            <option key={r.id ?? r.name} value={r.id ?? r.name}>{r.name}</option>
          ))}
        </select>
      </PageHeader>
      <section className="palette-strip" data-testid="color-palette">
        {palette.length === 0 && <p className="muted small">Nog geen kleuren: breng materialen aan of plaats producten met foto's.</p>}
        {palette.map((c) => (
          <div key={c.hex} className="pal-big" style={{ flexGrow: Math.max(0.6, c.weight * 10) }}>
            <span style={{ background: c.hex }} />
            <strong>{c.hex.toUpperCase()}</strong>
            <em>RGB {c.rgb.join(', ')}</em>
          </div>
        ))}
        {palette.length > 0 && (
          <button type="button" className="btn small" onClick={toBoard}>
            <LayoutDashboard size={13} /> Als moodboard
          </button>
        )}
      </section>
      <h2 className="pp-h2">Materialen</h2>
      {filtered.length === 0 && <Empty title="Geen materialen in deze selectie">Breng vloeren, behang of verf aan, of geef meubelonderdelen een materiaal.</Empty>}
      <div className="pal-list">
        {filtered.map((l) => (
          <MaterialRow key={l.key} m={l.material} usages={[...new Set(l.usages.filter((u) => !room || (u.room.id ?? u.room.name) === room).map((u) => `${u.room.name}: ${u.what}${u.area ? ` (${u.area.toFixed(1).replace('.', ',')} m²)` : ''}`))]} onColors={onColors} />
        ))}
      </div>
      {prods.length > 0 && (
        <>
          <h2 className="pp-h2">Kleuren uit productfoto's</h2>
          <div className="pal-products">
            {prods.map((p) => (
              <ProductColor key={p.key} id={p.photoAssetId!} name={p.name} onColors={onColors} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
