import { useEffect, useRef, useState } from 'react';
import { Droplet, Grid3x3, ImagePlus, Layers, Link2, Palette, Pipette, Plus, Scan, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { formatLength, formatNumber } from '../../core/units';
import { patternWarnings } from '../../core/patterns';
import { PLANK_CATEGORIES, PROPERTY_SOURCE_LABELS, TILE_CATEGORIES } from '../../model/materials';
import { wallpaperChecks } from '../../core/wallpaper';
import { pickColor } from '../../core/textureProcess';
import { fetchExternal, parsePrice, type LinkData } from '../../import/productLink';
import {
  DEFAULT_EDITS,
  GLOSS_LABELS,
  IMAGE_ROLES,
  LAYOUT_PATTERNS,
  MATERIAL_CATEGORIES,
  PRICE_UNIT_LABELS,
  type ColorRef,
  type Gloss,
  type ImageRole,
  type LayoutSpec,
  type Material,
  type MaterialCategory,
  type PaintStructure,
  type PbrMapKind,
  type PriceUnit,
  type WallpaperSpec,
} from '../../model/materials';
import { checkMaterial, newLayout, newMaterial } from '../../model/validateMaterial';
import { storeMaterialFile, useMaterialStore } from '../../store/materialStore';
import { useStatusStore } from '../../store/projectActions';
import { useProjectStore } from '../../store/projectStore';
import { useTextureEditorStore } from '../../store/textureEditorStore';
import { Dialog } from '../Dialog';
import { IconButton } from '../IconButton';
import { InfoTip } from '../InfoTip';
import { LengthInput } from '../LengthInput';
import { ValueInput } from '../ValueInput';
import { Field, FoundImages, LinkReader } from '../product/ProductEditorDialog';
import { useAssetUrl } from '../useAssetUrl';
import { assetPixels, IMAGE_ACCEPT, imageSize, isImageFile } from './imageUtils';
import { MaterialPreview, MaterialThumb } from './MaterialSwatch';

type Method = 'link' | 'product' | 'swatch' | 'texture' | 'photos' | 'color' | 'pbr';
type Tab = 'details' | 'images' | 'look' | 'advanced';

const METHODS: { m: Method; icon: React.ReactNode; title: string; text: string }[] = [
  { m: 'link', icon: <Link2 size={20} />, title: 'Productlink', text: 'Gegevens die de webshop zelf publiceert. Wat ontbreekt vul je aan.' },
  { m: 'product', icon: <ImagePlus size={20} />, title: 'Productafbeelding', text: 'Een afbeelding van de webshop of fabrikant; maak er met de editor een textuur van.' },
  { m: 'swatch', icon: <Scan size={20} />, title: 'Materiaalstaal', text: 'Foto of scan van een staal; kalibreer met een bekende maat.' },
  { m: 'texture', icon: <Grid3x3 size={20} />, title: 'Naadloze textuur', text: 'Een kant-en-klare herhalende textuur waarvan je de maat weet.' },
  { m: 'photos', icon: <Layers size={20} />, title: 'Eigen foto’s', text: 'Foto’s van het materiaal in het echt; corrigeer perspectief en kleur.' },
  { m: 'color', icon: <Palette size={20} />, title: 'Kleur', text: 'Verf of een effen materiaal: HEX, RGB, RAL of NCS.' },
  { m: 'pbr', icon: <Sparkles size={20} />, title: 'PBR-textuurbestanden', text: 'Professionele set: basiskleur, normal, roughness, metalness, AO, hoogte.' },
];

const ROLE_FOR: Partial<Record<Method, ImageRole>> = { product: 'product', swatch: 'swatch', texture: 'texture', photos: 'photo', pbr: 'texture', link: 'product' };

const STRUCTURES: { id: PaintStructure; label: string }[] = [
  { id: 'glad', label: 'Glad' },
  { id: 'kalkverf', label: 'Kalkverf (wolkig)' },
  { id: 'stuc', label: 'Stucwerk' },
  { id: 'beton', label: 'Betonlook' },
  { id: 'linnen', label: 'Linnenstructuur' },
];

const PBR_MAPS: { id: PbrMapKind; label: string; note: string }[] = [
  { id: 'normal', label: 'Normal map', note: 'Reliëf per pixel (OpenGL-formaat, groen omhoog)' },
  { id: 'roughness', label: 'Roughness', note: 'Ruwheid (groen kanaal)' },
  { id: 'metalness', label: 'Metalness', note: 'Metaal (blauw kanaal)' },
  { id: 'ao', label: 'Ambient occlusion', note: 'Schaduw in kieren (rood kanaal)' },
  { id: 'height', label: 'Height / displacement', note: 'Hoogtekaart; wordt als reliëf (bump) getoond' },
  { id: 'alpha', label: 'Transparantie', note: 'Wit = dicht, zwart = doorzichtig' },
];

const isWall = (c: MaterialCategory) => c === 'wallpaper' || c === 'mural' || c === 'paint';
const hexOk = (s: string) => /^#[0-9a-f]{6}$/i.test(s);

function rgbOf(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

function ImageCard({
  img,
  onRole,
  onRemove,
  onTexture,
  onPipette,
}: {
  img: Material['images'][number];
  onRole: (r: ImageRole) => void;
  onRemove: () => void;
  onTexture: () => void;
  onPipette: () => void;
}) {
  const url = useAssetUrl(img.assetId);
  const role = IMAGE_ROLES.find((r) => r.id === img.role)!;
  return (
    <div className="image-card">
      <div className="img">{url && <img src={url} alt={img.name} />}</div>
      <select className="mini-select" aria-label={`Soort afbeelding ${img.name}`} value={img.role} onChange={(e) => onRole(e.target.value as ImageRole)} data-tip={role.note}>
        {IMAGE_ROLES.map((r) => (
          <option key={r.id} value={r.id}>{r.label}</option>
        ))}
      </select>
      <div className="button-row left">
        <button type="button" className="btn small" disabled={img.role === 'ambiance'} onClick={onTexture} data-tip={img.role === 'ambiance' ? 'Een sfeerfoto is geen bruikbare textuur: kies een textuur, staal of eigen foto' : 'Maak hier een textuur op ware grootte van'}>
          <Wand2 size={12} /> Textuur maken
        </button>
        <IconButton tip="Kleur kiezen uit deze afbeelding" onClick={onPipette}>
          <Pipette size={13} />
        </IconButton>
        <IconButton tip="Verwijderen" onClick={onRemove}>
          <Trash2 size={13} />
        </IconButton>
      </div>
    </div>
  );
}

/** Pipet: klik op de afbeelding om de gemiddelde kleur van een klein vlakje te kiezen. */
function PipettePanel({ assetId, onPick, onClose }: { assetId: string; onPick: (hex: string) => void; onClose: () => void }) {
  const url = useAssetUrl(assetId);
  const [hover, setHover] = useState<string | null>(null);
  const pixels = useRef<Awaited<ReturnType<typeof assetPixels>> | null>(null);
  useEffect(() => {
    void assetPixels(assetId, 1600).then((p) => (pixels.current = p));
  }, [assetId]);
  const at = (e: React.MouseEvent<HTMLImageElement>) => {
    const p = pixels.current;
    if (!p) return null;
    const r = e.currentTarget.getBoundingClientRect();
    return pickColor(p, ((e.clientX - r.left) / r.width) * p.width, ((e.clientY - r.top) / r.height) * p.height, 3);
  };
  return (
    <div className="pipette">
      <p className="muted small">Klik op de afbeelding om de kleur over te nemen (gemiddelde van een vlakje van 7 × 7 pixels).</p>
      {url && <img src={url} alt="" onMouseMove={(e) => setHover(at(e))} onClick={(e) => { const c = at(e); if (c) onPick(c); }} />}
      <div className="button-row left">
        {hover && <span className="swatch-dot" style={{ background: hover }} />} <span className="small">{hover ?? ''}</span>
        <button type="button" className="btn small" onClick={onClose}>Klaar</button>
      </div>
    </div>
  );
}

export function MaterialEditorDialog() {
  const editing = useMaterialStore((s) => s.editing);
  const unit = useProjectStore((s) => s.project.settings.displayUnit);
  const [draft, setDraft] = useState<Material | null>(null);
  const [method, setMethod] = useState<Method | null>(null);
  const [tab, setTab] = useState<Tab>('details');
  const [advanced, setAdvanced] = useState(false);
  const [link, setLink] = useState<LinkData | null>(null);
  const [pipette, setPipette] = useState<string | null>(null);
  const [readFields, setReadFields] = useState<Set<string>>(new Set());
  const [refDraft, setRefDraft] = useState<ColorRef>({ system: 'RAL', code: '' });

  useEffect(() => {
    if (!editing) return;
    setDraft(editing.material ? structuredClone(editing.material) : newMaterial(editing.category ?? 'wallpaper'));
    setMethod(editing.material ? 'color' : null);
    setTab('details');
    setAdvanced(false);
    setLink(null);
    setPipette(null);
    setReadFields(new Set());
  }, [editing]);

  if (!editing || !draft) return null;
  const isNew = !editing.material;
  const close = () => useMaterialStore.getState().closeEditor();
  const change = (p: Partial<Material>) => setDraft((d) => (d ? { ...d, ...p } : d));
  const changeWallpaper = (p: Partial<WallpaperSpec>) => setDraft((d) => (d && d.wallpaper ? { ...d, wallpaper: { ...d.wallpaper, ...p } } : d));
  const changeLayout = (p: Partial<LayoutSpec>) => setDraft((d) => (d && d.layout ? { ...d, layout: { ...d.layout, ...p } } : d));

  const setCategory = (category: MaterialCategory) => {
    // Typespecifieke instellingen aanmaken als ze ontbreken; nooit maten invullen.
    const base = newMaterial(category);
    setDraft((d) =>
      d
        ? {
            ...d,
            category,
            priceUnit: d.price === null ? base.priceUnit : d.priceUnit,
            // Alleen de instellingen die bij de nieuwe categorie horen; bestaande waarden blijven bewaard.
            wallpaper: category === 'wallpaper' ? d.wallpaper ?? base.wallpaper : null,
            mural: category === 'mural' ? d.mural ?? base.mural : null,
            paint: category === 'paint' ? d.paint ?? base.paint : null,
            layout: base.layout ? (d.layout ? { ...d.layout, unit: base.layout.unit } : base.layout) : d.layout && !['wallpaper', 'mural', 'paint'].includes(category) ? d.layout : null,
            surface: d.images.length || d.texture ? d.surface : base.surface,
          }
        : d,
    );
  };

  const addImages = async (files: FileList | File[], role: ImageRole) => {
    const added: Material['images'] = [];
    for (const f of Array.from(files)) {
      if (!isImageFile(f)) {
        useStatusStore.getState().setMessage(`“${f.name}” is geen PNG, JPG of WebP.`);
        continue;
      }
      const s = await storeMaterialFile(f, f.name);
      added.push({ assetId: s.assetId, role, name: f.name, mimeType: s.mimeType, bytes: s.bytes });
    }
    setDraft((d) => (d ? { ...d, images: [...d.images, ...added] } : d));
    return added;
  };

  /** Een naadloze textuur: direct bruikbaar, alleen de maat moet nog worden ingevuld. */
  const useSeamless = async (file: File) => {
    const [img] = await addImages([file], 'texture');
    if (!img) return;
    const size = await imageSize(file);
    setDraft((d) => (d ? { ...d, texture: { assetId: img.assetId, sourceAssetId: img.assetId, width: null, height: null, edits: structuredClone(DEFAULT_EDITS), pixelWidth: size.width, pixelHeight: size.height } } : d));
    setTab('look');
  };

  const openTextureEditor = (sourceAssetId: string) => {
    useTextureEditorStore.getState().open({
      sourceAssetId,
      initial: draft.texture?.sourceAssetId === sourceAssetId ? draft.texture : null,
      hints: draft.wallpaper ? { rollWidth: draft.wallpaper.rollWidth, patternRepeat: draft.wallpaper.patternRepeat, horizontalRepeat: draft.wallpaper.horizontalRepeat } : undefined,
      onDone: (texture) => {
        setDraft((d) => (d ? { ...d, texture } : d));
        setTab('look');
      },
    });
  };

  const applyLink = (data: LinkData, url: string) => {
    setLink(data);
    const p: Partial<Material> = { url };
    const fields = new Set<string>();
    if (data.name) ((p.name = data.name), fields.add('name'));
    if (data.brand) ((p.brand = data.brand), fields.add('brand'));
    if (data.manufacturer) ((p.manufacturer = data.manufacturer), fields.add('manufacturer'));
    if (data.shop) ((p.shop = data.shop), fields.add('shop'));
    if (data.sku) ((p.sku = data.sku), fields.add('sku'));
    if (data.price !== undefined) ((p.price = data.price), fields.add('price'));
    setReadFields(fields);
    change(p);
  };

  const addImageFromUrl = async (u: string) => {
    const res = await fetchExternal(u, 'blob');
    if (!res.ok || !(res.body instanceof Blob) || !/^image\/(png|jpeg|webp)/.test(res.body.type)) return false;
    const s = await storeMaterialFile(res.body, u.split('/').pop() ?? 'afbeelding');
    setDraft((d) => (d ? { ...d, images: [...d.images, { assetId: s.assetId, role: 'product', name: u.split('/').pop() ?? 'afbeelding', mimeType: s.mimeType, bytes: s.bytes }] } : d));
    return true;
  };

  const start = (m: Method) => {
    setMethod(m);
    if (m === 'color') {
      setCategory(draft.category === 'wallpaper' ? 'paint' : draft.category);
      setTab('look');
    } else if (m === 'pbr') {
      setAdvanced(true);
      setTab('advanced');
    } else if (m === 'link') setTab('details');
    else setTab('images');
  };

  const save = async () => {
    const checked = checkMaterial({ ...draft, name: draft.name.trim() || 'Naamloos materiaal' });
    if (typeof checked === 'string') return;
    const saved = await useMaterialStore.getState().save(checked);
    if (useProjectStore.getState().project.materials.some((m) => m.id === saved.id)) useProjectStore.getState().syncMaterial(saved);
    useStatusStore.getState().setMessage(`“${saved.name}” is opgeslagen in je materialenbibliotheek.`);
    close();
  };

  if (isNew && !method) {
    return (
      <Dialog title="Materiaal toevoegen" onClose={close} wide>
        <div className="field-row">
          <label>Categorie</label>
          <select className="mini-select" aria-label="Materiaalcategorie" value={draft.category} onChange={(e) => setCategory(e.target.value as MaterialCategory)}>
            {MATERIAL_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
        </div>
        <div className="choices two">
          {METHODS.map((c) => (
            <button key={c.m} type="button" className="choice" onClick={() => start(c.m)}>
              <span className="choice-icon">{c.icon}</span>
              <span>
                <strong>{c.title}</strong>
                <span className="muted">{c.text}</span>
              </span>
            </button>
          ))}
        </div>
      </Dialog>
    );
  }

  const tex = draft.texture;
  const w = draft.wallpaper;
  const l = draft.layout;
  const showLayout = !!l && [...TILE_CATEGORIES, ...PLANK_CATEGORIES, 'veneer', 'other'].includes(draft.category);
  const fileInput = (role: ImageRole, label: string, multiple = true) => (
    <label className="btn small file-btn">
      <ImagePlus size={13} /> {label}
      <input type="file" accept={IMAGE_ACCEPT} multiple={multiple} hidden onChange={(e) => e.target.files && void addImages(e.target.files, role).then(() => (e.target.value = ''))} />
    </label>
  );

  return (
    <Dialog
      title={isNew ? 'Nieuw materiaal' : `Materiaal bewerken: ${editing.material!.name}`}
      onClose={close}
      wide
      footer={
        <>
          <label className="check small">
            <input type="checkbox" checked={advanced} onChange={(e) => setAdvanced(e.target.checked)} /> Geavanceerde instellingen
          </label>
          <div className="button-row">
            <button type="button" className="btn" onClick={close}>Annuleren</button>
            <button type="button" className="btn primary" onClick={() => void save()}>Opslaan in bibliotheek</button>
          </div>
        </>
      }
    >
      <div className="tabs" role="tablist">
        {(
          [
            ['details', 'Gegevens'],
            ['images', `Afbeeldingen (${draft.images.length})`],
            ['look', 'Weergave en maten'],
            ...(advanced ? [['advanced', 'PBR en oppervlak']] : []),
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'details' && (
        <div className="editor-grid">
          <div>
            <h4>Productlink</h4>
            <LinkReader initialUrl={draft.url} onRead={applyLink} />
            <h4>Materiaal</h4>
            <Field label="Naam" read={readFields.has('name')}>
              <input className="input text" value={draft.name} onChange={(e) => change({ name: e.target.value })} aria-label="Materiaalnaam" />
            </Field>
            <Field label="Categorie">
              <select className="mini-select" aria-label="Materiaalcategorie" value={draft.category} onChange={(e) => setCategory(e.target.value as MaterialCategory)}>
                {MATERIAL_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
            </Field>
            <Field label="Merk" read={readFields.has('brand')}>
              <input className="input text" value={draft.brand} onChange={(e) => change({ brand: e.target.value })} aria-label="Merk" />
            </Field>
            <Field label="Fabrikant" read={readFields.has('manufacturer')}>
              <input className="input text" value={draft.manufacturer} onChange={(e) => change({ manufacturer: e.target.value })} aria-label="Fabrikant" />
            </Field>
            <Field label="Winkel" read={readFields.has('shop')}>
              <input className="input text" value={draft.shop} onChange={(e) => change({ shop: e.target.value })} aria-label="Winkel" />
            </Field>
            <Field label="Artikelnummer" read={readFields.has('sku')}>
              <input className="input text" value={draft.sku} onChange={(e) => change({ sku: e.target.value })} aria-label="Artikelnummer" />
            </Field>
          </div>
          <div>
            <h4>Prijs</h4>
            <Field label="Prijs" read={readFields.has('price')}>
              <ValueInput ariaLabel="Prijs" value={draft.price} placeholder="onbekend" min={0} format={(v) => formatNumber(v, 2)} parse={(t) => parsePrice(t) ?? null} suffix="€" onCommit={(price) => change({ price })} />
            </Field>
            <Field label="Per">
              <select className="mini-select" aria-label="Prijseenheid" value={draft.priceUnit} onChange={(e) => change({ priceUnit: e.target.value as PriceUnit })}>
                {Object.entries(PRICE_UNIT_LABELS).map(([id, label]) => (
                  <option key={id} value={id}>{label}</option>
                ))}
              </select>
            </Field>
            {(draft.priceUnit === 'package' || draft.category === 'paint' || draft.layout) && (
              <Field label={draft.category === 'paint' ? 'Inhoud blik' : 'Inhoud pak'}>
                <ValueInput ariaLabel="Inhoud verpakking" value={draft.packageSize} placeholder="onbekend" min={0.01} max={1000} format={(v) => formatNumber(v, 2)} parse={(t) => parsePrice(t) ?? null} suffix={draft.category === 'paint' ? 'liter' : 'm²'} onCommit={(packageSize) => change({ packageSize })} />
              </Field>
            )}
            <h4>Notities</h4>
            <textarea className="input text" rows={4} value={draft.notes} onChange={(e) => change({ notes: e.target.value })} aria-label="Notities" />
            {link && <FoundImages images={link.images} onAdd={addImageFromUrl} />}
          </div>
        </div>
      )}

      {tab === 'images' && (
        <div>
          <p className="muted small">
            Geef bij iedere afbeelding aan wat het is. Alleen een <strong>textuur</strong> komt op het oppervlak. Een sfeerfoto (bijvoorbeeld behang op een bestaande muur) is geen bruikbare textuur; een productafbeelding, staal of eigen foto kun je met de textuureditor omzetten.
          </p>
          <div className="button-row left wrap">
            {fileInput(ROLE_FOR[method ?? 'photos'] ?? 'photo', 'Afbeeldingen toevoegen')}
            {fileInput('ambiance', 'Sfeerfoto toevoegen')}
            <label className="btn small file-btn" data-tip="Een kant-en-klare herhalende textuur: één herhaling recht van voren">
              <Grid3x3 size={13} /> Naadloze textuur uploaden
              <input type="file" accept={IMAGE_ACCEPT} hidden onChange={(e) => e.target.files?.[0] && void useSeamless(e.target.files[0]).then(() => (e.target.value = ''))} />
            </label>
          </div>
          <div className="image-grid">
            {draft.images.map((img) => (
              <ImageCard
                key={img.assetId}
                img={img}
                onRole={(role) => change({ images: draft.images.map((x) => (x.assetId === img.assetId ? { ...x, role } : x)) })}
                onRemove={() => change({ images: draft.images.filter((x) => x.assetId !== img.assetId), texture: draft.texture?.sourceAssetId === img.assetId ? null : draft.texture })}
                onTexture={() => openTextureEditor(img.assetId)}
                onPipette={() => setPipette(img.assetId)}
              />
            ))}
          </div>
          {pipette && <PipettePanel assetId={pipette} onPick={(color) => change({ color })} onClose={() => setPipette(null)} />}
          {draft.images.length === 0 && <p className="muted">Nog geen afbeeldingen.</p>}
        </div>
      )}

      {tab === 'look' && (
        <div className="editor-grid">
          <div>
            {draft.category !== 'paint' && (
              <>
                <h4>
                  Textuur
                  <InfoTip text="Eén herhaling van het patroon, recht van voren, met de werkelijke breedte en hoogte. Zonder bekende maat wordt de textuur niet op het oppervlak getoond: er wordt nooit een maat geraden." />
                </h4>
                {tex ? (
                  <div className="texture-row">
                    <MaterialThumb material={draft} />
                    <div>
                      <div className="field-row">
                        <label>Breedte</label>
                        <LengthInput ariaLabel="Textuurbreedte" value={tex.width} placeholder="onbekend" min={0.001} max={20} onCommit={(width) => change({ texture: { ...tex, width } })} />
                      </div>
                      <div className="field-row">
                        <label>Hoogte</label>
                        <LengthInput ariaLabel="Textuurhoogte" value={tex.height} placeholder="onbekend" min={0.001} max={20} onCommit={(height) => change({ texture: { ...tex, height } })} />
                      </div>
                      <div className="button-row left wrap">
                        <button type="button" className="btn small" onClick={() => openTextureEditor(tex.sourceAssetId)}>
                          <Wand2 size={12} /> Bewerken en kalibreren
                        </button>
                        {tex.width && !tex.height && (
                          <button type="button" className="btn small" onClick={() => change({ texture: { ...tex, height: Math.round(((tex.width! * tex.pixelHeight) / tex.pixelWidth) * 10000) / 10000 } })}>
                            Hoogte uit verhouding
                          </button>
                        )}
                        <button type="button" className="btn small" onClick={() => change({ texture: null })}>
                          Verwijderen
                        </button>
                      </div>
                      {(!tex.width || !tex.height) && <p className="warn-note small">Vul de werkelijke maat in, anders wordt de textuur niet getoond.</p>}
                    </div>
                  </div>
                ) : (
                  <div className="button-row left wrap">
                    <label className="btn small file-btn">
                      <Grid3x3 size={13} /> Naadloze textuur uploaden
                      <input type="file" accept={IMAGE_ACCEPT} hidden onChange={(e) => e.target.files?.[0] && void useSeamless(e.target.files[0])} />
                    </label>
                    {draft.images.some((i) => i.role !== 'ambiance') && (
                      <button type="button" className="btn small" onClick={() => setTab('images')}>
                        Textuur maken uit een afbeelding
                      </button>
                    )}
                  </div>
                )}
                {!tex && <p className="muted small">Zonder textuur wordt de basiskleur gebruikt.</p>}
              </>
            )}

            <h4>Kleur</h4>
            <div className="field-row">
              <label>{draft.category === 'paint' ? 'Verfkleur' : 'Basiskleur'}</label>
              <div className="color-fields">
                <input type="color" className="color-input" aria-label="Kleur" value={draft.color} onChange={(e) => change({ color: e.target.value })} />
                <input className="input text mono" aria-label="HEX-kleur" defaultValue={draft.color} key={draft.color} onBlur={(e) => hexOk(e.target.value.trim()) && change({ color: e.target.value.trim().toLowerCase() })} />
              </div>
            </div>
            <div className="field-row">
              <label>RGB</label>
              <div className="rgb-fields">
                {rgbOf(draft.color).map((v, i) => (
                  <input
                    key={`${i}-${draft.color}`}
                    className="input text mono"
                    aria-label={['Rood', 'Groen', 'Blauw'][i]}
                    defaultValue={v}
                    onBlur={(e) => {
                      const n = Math.round(Number(e.target.value));
                      if (!Number.isFinite(n) || n < 0 || n > 255) return;
                      const rgb = rgbOf(draft.color);
                      rgb[i] = n;
                      change({ color: `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}` });
                    }}
                  />
                ))}
              </div>
            </div>
            {draft.images.length > 0 && (
              <button type="button" className="btn small" onClick={() => setPipette(draft.images.find((i) => i.role === 'swatch')?.assetId ?? draft.images[0].assetId)}>
                <Pipette size={12} /> Pipet op een afbeelding
              </button>
            )}
            {pipette && tab === 'look' && <PipettePanel assetId={pipette} onPick={(color) => change({ color })} onClose={() => setPipette(null)} />}

            {draft.paint && (
              <>
                <h4>Verf</h4>
                <div className="field-row">
                  <label>Kleurcodes</label>
                  <div className="ref-list">
                    {draft.paint.colorRefs.map((r, i) => (
                      <span key={i} className="badge">
                        {r.system} {r.code}
                        <button type="button" aria-label="Verwijderen" onClick={() => change({ paint: { ...draft.paint!, colorRefs: draft.paint!.colorRefs.filter((_, j) => j !== i) } })}>×</button>
                      </span>
                    ))}
                  </div>
                </div>
                <div className="field-row">
                  <label>Toevoegen</label>
                  <div className="color-fields">
                    <select className="mini-select" aria-label="Kleursysteem" value={refDraft.system} onChange={(e) => setRefDraft({ ...refDraft, system: e.target.value as ColorRef['system'] })}>
                      {['RAL', 'NCS', 'merk', 'anders'].map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                    <input className="input text" aria-label="Kleurcode" placeholder={refDraft.system === 'NCS' ? 'S 1005-Y20R' : refDraft.system === 'RAL' ? '9010' : 'code'} value={refDraft.code} onChange={(e) => setRefDraft({ ...refDraft, code: e.target.value })} />
                    <IconButton tip="Code toevoegen" disabled={!refDraft.code.trim()} onClick={() => (change({ paint: { ...draft.paint!, colorRefs: [...draft.paint!.colorRefs, { ...refDraft, code: refDraft.code.trim() }] } }), setRefDraft({ ...refDraft, code: '' }))}>
                      <Plus size={13} />
                    </IconButton>
                  </div>
                </div>
                <p className="muted small">De HEX-waarde bij een RAL- of NCS-code vul je zelf in (bijvoorbeeld van de kleurenwaaier of de fabrikant); er wordt niets omgerekend.</p>
                <div className="field-row">
                  <label>Structuur</label>
                  <select className="mini-select" aria-label="Verfstructuur" value={draft.paint.structure} onChange={(e) => change({ paint: { ...draft.paint!, structure: e.target.value as PaintStructure } })}>
                    {STRUCTURES.map((s) => (
                      <option key={s.id} value={s.id}>{s.label}</option>
                    ))}
                  </select>
                </div>
                <div className="field-row">
                  <label>Dekking</label>
                  <ValueInput ariaLabel="Dekking in m² per liter" value={draft.paint.coverage} placeholder="onbekend" min={0.5} max={40} format={(v) => formatNumber(v, 1)} parse={(t) => parsePrice(t) ?? null} suffix="m²/l" onCommit={(coverage) => change({ paint: { ...draft.paint!, coverage } })} />
                </div>
                <div className="field-row">
                  <label>Lagen</label>
                  <ValueInput ariaLabel="Aantal lagen" value={draft.paint.coats} min={1} max={5} step={1} format={(v) => String(v)} parse={(t) => (Number.isFinite(Number(t)) ? Math.round(Number(t)) : null)} onCommit={(coats) => change({ paint: { ...draft.paint!, coats } })} />
                </div>
                <p className="note small">Een digitale kleur is een benadering van het fysieke verfstaal. Licht, je beeldscherm en de glansgraad beïnvloeden hoe de kleur er in het echt uitziet. Controleer altijd met een echt staal op de muur.</p>
              </>
            )}

            <h4>Glans</h4>
            <div className="segmented small" role="group" aria-label="Glansgraad">
              {(Object.keys(GLOSS_LABELS) as Gloss[]).map((g) => (
                <button key={g} type="button" aria-pressed={draft.surface.gloss === g} onClick={() => change({ surface: { ...draft.surface, gloss: g } })}>
                  {GLOSS_LABELS[g]}
                </button>
              ))}
              <button type="button" aria-pressed={draft.surface.gloss === null} onClick={() => change({ surface: { ...draft.surface, gloss: null } })} data-tip="Ruwheid zelf instellen bij de geavanceerde instellingen">
                Eigen
              </button>
            </div>
          </div>

          <div>
            <h4>Voorvertoning op ware schaal</h4>
            <MaterialPreview material={draft} />
            <p className="muted small">Dezelfde weergave als in de werkruimte. {tex && tex.width && tex.height ? `Eén herhaling is ${formatLength(tex.width, unit)} × ${formatLength(tex.height, unit)}.` : ''}</p>

            {w && (
              <>
                <h4>
                  Behang
                  <InfoTip text="Vul de maten in zoals ze op het etiket of de productpagina staan. Ontbrekende maten blijven leeg; het patroon wordt dan niet als behangbanen getoond." />
                </h4>
                <div className="field-row">
                  <label>Soort</label>
                  <select className="mini-select" aria-label="Soort behang" value={w.kind} onChange={(e) => changeWallpaper({ kind: e.target.value as WallpaperSpec['kind'] })}>
                    <option value="pattern">Herhalend patroon</option>
                    <option value="strip">Afbeelding van één baan</option>
                    <option value="panel">Niet-herhalend paneel</option>
                  </select>
                </div>
                <div className="field-row">
                  <label>Rolbreedte</label>
                  <LengthInput ariaLabel="Rolbreedte" value={w.rollWidth} placeholder="onbekend" min={0.1} max={3} onCommit={(rollWidth) => changeWallpaper({ rollWidth })} />
                </div>
                <div className="field-row">
                  <label>Rollengte</label>
                  <LengthInput ariaLabel="Rollengte" value={w.rollLength} placeholder="onbekend" min={0.5} max={100} onCommit={(rollLength) => changeWallpaper({ rollLength })} />
                </div>
                <div className="field-row">
                  <label>Rapport</label>
                  <LengthInput ariaLabel="Verticaal patroonrapport" value={w.patternRepeat} placeholder="onbekend" min={0.001} max={5} onCommit={(patternRepeat) => changeWallpaper({ patternRepeat })} />
                </div>
                <div className="field-row">
                  <label>Horizontaal</label>
                  <LengthInput ariaLabel="Horizontale patroonherhaling" value={w.horizontalRepeat} placeholder="onbekend" min={0.001} max={5} onCommit={(horizontalRepeat) => changeWallpaper({ horizontalRepeat })} />
                </div>
                <div className="field-row">
                  <label>Aanzet</label>
                  <select className="mini-select" aria-label="Aanzet" value={w.match} onChange={(e) => changeWallpaper({ match: e.target.value as WallpaperSpec['match'] })}>
                    <option value="straight">Rechte aanzet</option>
                    <option value="offset">Verspringende aanzet</option>
                    <option value="free">Vrije aanzet</option>
                  </select>
                </div>
                {w.match === 'offset' && (
                  <div className="field-row">
                    <label>Verspringing</label>
                    <div className="color-fields">
                      <LengthInput ariaLabel="Verspringing per baan" value={w.offset} min={0} max={5} onCommit={(offset) => changeWallpaper({ offset })} />
                      {w.patternRepeat && (
                        <button type="button" className="btn small" onClick={() => changeWallpaper({ offset: Math.round((w.patternRepeat! / 2) * 10000) / 10000 })}>
                          Half rapport
                        </button>
                      )}
                    </div>
                  </div>
                )}
                <div className="field-row">
                  <label>Draairichting</label>
                  <select className="mini-select" aria-label="Draairichting" value={w.direction} onChange={(e) => changeWallpaper({ direction: e.target.value as WallpaperSpec['direction'] })}>
                    <option value="vertical">Banen verticaal</option>
                    <option value="horizontal">Banen horizontaal (gedraaid)</option>
                  </select>
                </div>
                {wallpaperChecks(draft).map((msg) => (
                  <p key={msg} className="warn-note small">{msg}</p>
                ))}
              </>
            )}

            {draft.mural && (
              <>
                <h4>Fotobehang</h4>
                <div className="field-row">
                  <label>Totale breedte</label>
                  <LengthInput ariaLabel="Totale breedte fotobehang" value={draft.mural.totalWidth} placeholder="onbekend" min={0.1} max={30} onCommit={(totalWidth) => change({ mural: { ...draft.mural!, totalWidth } })} />
                </div>
                <div className="field-row">
                  <label>Totale hoogte</label>
                  <LengthInput ariaLabel="Totale hoogte fotobehang" value={draft.mural.totalHeight} placeholder="onbekend" min={0.1} max={10} onCommit={(totalHeight) => change({ mural: { ...draft.mural!, totalHeight } })} />
                </div>
                <div className="field-row">
                  <label>Paneelbreedte</label>
                  <LengthInput ariaLabel="Paneelbreedte" value={draft.mural.panelWidth} placeholder="onbekend" min={0.1} max={5} onCommit={(panelWidth) => change({ mural: { ...draft.mural!, panelWidth } })} />
                </div>
                {tex && draft.mural.totalWidth && draft.mural.totalHeight && Math.abs(tex.pixelWidth / tex.pixelHeight - draft.mural.totalWidth / draft.mural.totalHeight) > 0.02 && (
                  <p className="warn-note small">
                    De verhouding van de afbeelding ({formatNumber(tex.pixelWidth / tex.pixelHeight, 2)}) wijkt af van de maat ({formatNumber(draft.mural.totalWidth / draft.mural.totalHeight, 2)}). Snijd de afbeelding bij in de textuureditor, zodat niets wordt vervormd.
                  </p>
                )}
                <p className="muted small">Gebruik de textuur als de complete afbeelding. Positie en een eventuele proportionele schaalcorrectie stel je per wand in.</p>
              </>
            )}

            {showLayout && l && (
              <>
                <h4>{l.unit === 'plank' ? 'Planken' : 'Tegels'}</h4>
                <div className="field-row">
                  <label>Soort</label>
                  <div className="segmented small">
                    {(['tile', 'plank'] as const).map((u) => (
                      <button key={u} type="button" aria-pressed={l.unit === u} onClick={() => change({ layout: { ...newLayout(u), width: l.width, length: l.length, seed: l.seed, variants: l.variants, colors: l.colors } })}>
                        {u === 'tile' ? 'Tegel' : 'Plank'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="field-row">
                  <label>{l.unit === 'plank' ? 'Plankbreedte' : 'Tegelbreedte'}</label>
                  <LengthInput ariaLabel={l.unit === 'plank' ? 'Plankbreedte' : 'Tegelbreedte'} value={l.width || null} placeholder="onbekend" min={0.005} max={3} onCommit={(width) => changeLayout({ width })} />
                </div>
                <div className="field-row">
                  <label>{l.unit === 'plank' ? 'Planklengte' : 'Tegellengte'}</label>
                  <LengthInput ariaLabel={l.unit === 'plank' ? 'Planklengte' : 'Tegellengte'} value={l.length || null} placeholder="onbekend" min={0.005} max={6} onCommit={(length) => changeLayout({ length })} />
                </div>
                <div className="field-row">
                  <label>Voeg</label>
                  <div className="color-fields">
                    <LengthInput ariaLabel="Voegbreedte" value={l.joint} min={0} max={0.05} onCommit={(joint) => changeLayout({ joint })} />
                    <input type="color" className="color-input" aria-label="Voegkleur" value={l.jointColor} onChange={(e) => changeLayout({ jointColor: e.target.value })} />
                  </div>
                </div>
                <div className="field-row">
                  <label>Legpatroon</label>
                  <select className="mini-select" aria-label="Legpatroon" value={l.pattern} onChange={(e) => changeLayout({ pattern: e.target.value as LayoutSpec['pattern'] })}>
                    {LAYOUT_PATTERNS.filter((p) => p.for.includes(l.unit)).map((p) => (
                      <option key={p.id} value={p.id}>{p.label}</option>
                    ))}
                  </select>
                </div>
                {l.width > 0 && l.length > 0 && patternWarnings(l).map((w) => (
                  <p key={w} className="warn-note small">{w}</p>
                ))}
                <div className="field-row">
                  <label>Legrichting</label>
                  <ValueInput ariaLabel="Legrichting in graden" value={l.angle} format={(v) => formatNumber((v * 180) / Math.PI, 1)} parse={(t) => { const n = parsePrice(t); return n === undefined ? null : (n * Math.PI) / 180; }} suffix="°" onCommit={(angle) => changeLayout({ angle })} />
                </div>
                <div className="field-row">
                  <label>Kleurvariatie</label>
                  <input type="range" min={0} max={1} step={0.05} value={l.colorVariation} onChange={(e) => changeLayout({ colorVariation: Number(e.target.value) })} aria-label="Kleurvariatie" />
                </div>
                {l.unit === 'plank' && (
                  <div className="field-row">
                    <label>Vellingkant</label>
                    <LengthInput ariaLabel="Vellingkant" value={l.bevel} min={0} max={0.01} onCommit={(bevel) => changeLayout({ bevel })} />
                  </div>
                )}
                <div className="field-row">
                  <label>Kleuren</label>
                  <div className="ref-list">
                    {l.colors.map((c, i) => (
                      <span key={i} className="badge">
                        <span className="swatch-dot" style={{ background: c }} />
                        <button type="button" aria-label="Verwijderen" onClick={() => changeLayout({ colors: l.colors.filter((_, j) => j !== i) })}>×</button>
                      </span>
                    ))}
                    <input type="color" className="color-input" aria-label="Kleur toevoegen" value="#c9c2b6" onChange={(e) => changeLayout({ colors: [...l.colors, e.target.value].slice(0, 8) })} data-tip="Voeg een kleur toe; tegels of planken krijgen willekeurig (maar steeds hetzelfde) een van de kleuren" />
                  </div>
                </div>
                <div className="field-row">
                  <label>Varianten</label>
                  <div className="ref-list">
                    {l.variants.map((v, i) => (
                      <span key={v.assetId} className="badge">
                        {v.name.slice(0, 16)}
                        <button type="button" aria-label="Verwijderen" onClick={() => changeLayout({ variants: l.variants.filter((_, j) => j !== i) })}>×</button>
                      </span>
                    ))}
                    {l.variants.length < 4 && (
                      <label className="btn small file-btn" data-tip={'Afbeelding van één tegel of plank (recht van voren, bijgesneden).\nTot vier varianten; zo herhaalt dezelfde nerf zich niet steeds.'}>
                        <Plus size={12} /> Afbeelding
                        <input
                          type="file"
                          accept={IMAGE_ACCEPT}
                          multiple
                          hidden
                          onChange={async (e) => {
                            const files = Array.from(e.target.files ?? []).filter(isImageFile).slice(0, 4 - l.variants.length);
                            const added: LayoutSpec["variants"] = [];
                            for (const f of files) {
                              const s = await storeMaterialFile(f, f.name);
                              added.push({ assetId: s.assetId, name: f.name, mimeType: s.mimeType, bytes: s.bytes });
                            }
                            setDraft((d) => (d && d.layout ? { ...d, layout: { ...d.layout, variants: [...d.layout.variants, ...added] } } : d));
                          }}
                        />
                      </label>
                    )}
                  </div>
                </div>
                <p className="muted small">
                  Een textuur of variant hoort bij één {l.unit === 'plank' ? 'plank' : 'tegel'} en wordt over de hele eenheid gelegd. De variatie is reproduceerbaar: het patroon verandert niet bij een volgende weergave.
                </p>
                <button type="button" className="btn small" onClick={() => changeLayout({ seed: Math.floor(Math.random() * 100000) })}>
                  Andere verdeling kiezen
                </button>
              </>
            )}
            {!draft.layout && !draft.wallpaper && !draft.mural && !isWall(draft.category) && (
              <button type="button" className="btn small" onClick={() => change({ layout: newLayout(PLANK_CATEGORIES.includes(draft.category) || draft.category === 'veneer' ? 'plank' : 'tile') })}>
                <Droplet size={12} /> Legpatroon (tegels of planken) gebruiken
              </button>
            )}
          </div>
        </div>
      )}

      {tab === 'advanced' && (
        <div className="editor-grid">
          <div>
            <h4>
              PBR-texturen
              <InfoTip text="Alle technische texturen hebben dezelfde fysieke maat als de basistextuur en volgen dezelfde uitsnede op het oppervlak. Ze worden lineair gelezen; kleurtexturen als sRGB." />
            </h4>
            {!tex && <p className="warn-note small">Voeg eerst een basistextuur (albedo / base color) toe met zijn werkelijke maat; de andere texturen volgen die maat.</p>}
            {!tex && (
              <label className="btn small file-btn">
                <Grid3x3 size={13} /> Basiskleur (albedo) uploaden
                <input type="file" accept={IMAGE_ACCEPT} hidden onChange={(e) => e.target.files?.[0] && void useSeamless(e.target.files[0])} />
              </label>
            )}
            {PBR_MAPS.map((p) => {
              const map = draft.pbr[p.id];
              return (
                <div key={p.id} className="field-row">
                  <label data-tip={p.note}>{p.label}</label>
                  <div className="color-fields">
                    {map ? <span className="small">{map.name.slice(0, 22)}</span> : <span className="muted small">—</span>}
                    <label className="btn small file-btn">
                      {map ? 'Vervangen' : 'Uploaden'}
                      <input
                        type="file"
                        accept={IMAGE_ACCEPT}
                        hidden
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f || !isImageFile(f)) return;
                          const s = await storeMaterialFile(f, f.name);
                          setDraft((d) => (d ? { ...d, pbr: { ...d.pbr, [p.id]: { assetId: s.assetId, name: f.name, mimeType: s.mimeType, bytes: s.bytes } } } : d));
                        }}
                      />
                    </label>
                    {map && (
                      <IconButton tip="Verwijderen" onClick={() => change({ pbr: Object.fromEntries(Object.entries(draft.pbr).filter(([k]) => k !== p.id)) })}>
                        <Trash2 size={13} />
                      </IconButton>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div>
            <h4>Oppervlak</h4>
            <div className="field-row">
              <label>Ruwheid</label>
              <input type="range" min={0} max={1} step={0.01} value={draft.surface.roughness} disabled={draft.surface.gloss !== null} onChange={(e) => change({ surface: { ...draft.surface, roughness: Number(e.target.value) } })} aria-label="Ruwheid" data-tip={draft.surface.gloss ? 'Kies bij Glans “Eigen” om dit zelf in te stellen' : undefined} />
            </div>
            <div className="field-row">
              <label>Metaal</label>
              <input type="range" min={0} max={1} step={0.01} value={draft.surface.metalness} onChange={(e) => change({ surface: { ...draft.surface, metalness: Number(e.target.value) } })} aria-label="Metaal" />
            </div>
            <div className="field-row">
              <label>Reliëf</label>
              <input type="range" min={0} max={2} step={0.05} value={draft.surface.relief} onChange={(e) => change({ surface: { ...draft.surface, relief: Number(e.target.value) } })} aria-label="Sterkte van het reliëf" />
            </div>
            <div className="field-row">
              <label>Dekking</label>
              <input type="range" min={0.05} max={1} step={0.01} value={draft.surface.opacity} onChange={(e) => change({ surface: { ...draft.surface, opacity: Number(e.target.value) } })} aria-label="Dekking (transparantie)" />
            </div>
            <div className="field-row">
              <label>Glas</label>
              <input type="range" min={0} max={1} step={0.01} value={draft.surface.transmission} onChange={(e) => change({ surface: { ...draft.surface, transmission: Number(e.target.value) } })} aria-label="Doorzichtigheid (transmissie)" />
            </div>
            <div className="field-row">
              <label>Stofglans</label>
              <input type="range" min={0} max={1} step={0.01} value={draft.surface.sheen} onChange={(e) => change({ surface: { ...draft.surface, sheen: Number(e.target.value), propertySource: draft.surface.propertySource === 'geschat' ? 'eigen' : draft.surface.propertySource } })} aria-label="Stofglans (fluweel)" data-tip="Glans die met de kijkhoek verandert, zoals bij fluweel en velours" />
            </div>
            <div className="field-row">
              <label>Laklaag</label>
              <input type="range" min={0} max={1} step={0.01} value={draft.surface.clearcoat} onChange={(e) => change({ surface: { ...draft.surface, clearcoat: Number(e.target.value), propertySource: draft.surface.propertySource === 'geschat' ? 'eigen' : draft.surface.propertySource } })} aria-label="Laklaag" data-tip="Heldere toplaag: gelakt hout, geglazuurde tegel" />
            </div>
            {(draft.surface.transmission > 0 || draft.category === 'glass') && (
              <div className="field-row">
                <label>Brekingsindex</label>
                <input type="number" min={1} max={2.4} step={0.01} value={draft.surface.ior} onChange={(e) => change({ surface: { ...draft.surface, ior: Math.min(2.4, Math.max(1, Number(e.target.value) || 1.5)) } })} aria-label="Brekingsindex" />
              </div>
            )}
            <div className="field-row">
              <label>Bron</label>
              <select value={draft.surface.propertySource} onChange={(e) => change({ surface: { ...draft.surface, propertySource: e.target.value as 'fabrikant' | 'eigen' | 'geschat' } })} aria-label="Bron van de oppervlakte-eigenschappen">
                {Object.entries(PROPERTY_SOURCE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            {draft.surface.propertySource === 'geschat' && <p className="muted small">Ruwheid, glans en andere oppervlakte-eigenschappen zijn standaardwaarden voor deze categorie, geen opgave van de fabrikant.</p>}
            <p className="muted small">Een hoogtekaart wordt als reliëf getoond (bump). Vlakke wanden en vloeren worden niet geometrisch vervormd.</p>
            <MaterialPreview material={draft} width={2} height={1.25} />
          </div>
        </div>
      )}
    </Dialog>
  );
}
