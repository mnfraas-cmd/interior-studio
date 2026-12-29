import { useEffect, useState } from 'react';
import { Check, ClipboardPaste, Download, FileBox, ImagePlus, Link2, PencilRuler } from 'lucide-react';
import { formatLength, formatNumber } from '../../core/units';
import { fetchExternal, parsePrice as parsePriceRaw, parseProductHtml, type LinkData } from '../../import/productLink';
import { ValueInput } from '../ValueInput';

const parsePrice = (t: string) => parsePriceRaw(t) ?? null;
import { PRODUCT_CATEGORIES, type Product, type ProductCategory } from '../../model/product';
import { newProduct, storeLibraryFile, useLibraryStore } from '../../store/libraryStore';
import { useProjectStore } from '../../store/projectStore';
import { useStatusStore } from '../../store/projectActions';
import { Dialog } from '../Dialog';
import { LengthInput } from '../LengthInput';
import { ModelSection } from './ModelSection';
import { PhotoSection } from './PhotoSection';

type Method = 'link' | 'photos' | 'model' | 'manual';
type Tab = 'details' | 'photos' | 'model';

const FIELD_LABELS: Record<string, string> = {
  name: 'naam',
  brand: 'merk',
  shop: 'winkel',
  price: 'prijs',
  currency: 'valuta',
  color: 'kleur',
  material: 'materiaal',
  width: 'breedte',
  depth: 'diepte',
  height: 'hoogte',
  images: 'foto’s',
  sku: 'artikelnummer',
  manufacturer: 'fabrikant',
};

export function Field({ label, read, children }: { label: string; read?: boolean; children: React.ReactNode }) {
  return (
    <div className="field-row">
      <label>
        {label}
        {read && <span className="read-badge" data-tip="Automatisch uit de webshop gelezen; controleer het">webshop</span>}
      </label>
      {children}
    </div>
  );
}

/** Gegevens uit een productlink ophalen, met plakken van de paginabron als terugvaloptie. */
export function LinkReader({ initialUrl, onRead }: { initialUrl: string; onRead: (data: LinkData, url: string) => void }) {
  const [url, setUrl] = useState(initialUrl);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);
  const [html, setHtml] = useState('');

  const handle = (data: LinkData, pageUrl: string) => {
    onRead(data, pageUrl);
    const fields = data.found.map((f) => FIELD_LABELS[f.field] ?? f.field);
    const rejected = (data.rejected ?? []).map((r) => `${FIELD_LABELS[r.field] ?? r.field}: ${r.reason}`);
    setMessage(
      (fields.length ? `Gevonden: ${fields.join(', ')}. Controleer en vul de rest zelf aan.` : 'Op deze pagina staan geen gestructureerde productgegevens. Vul de gegevens zelf in.') +
        (rejected.length ? ` Niet overgenomen: ${rejected.join('; ')}.` : ''),
    );
  };

  const read = async () => {
    if (!/^https?:\/\//i.test(url.trim())) return setMessage('Vul een volledige link in, beginnend met https://');
    setBusy(true);
    setMessage(null);
    const result = await fetchExternal(url.trim(), 'text');
    setBusy(false);
    if (result.ok && typeof result.body === 'string') handle(parseProductHtml(result.body, result.finalUrl ?? url.trim()), url.trim());
    else {
      onRead({ images: [], found: [] }, url.trim());
      setMessage(`De pagina kon niet automatisch worden opgehaald (${result.reason}). Je kunt de paginabron plakken of de gegevens zelf invullen.`);
      setPasting(true);
    }
  };

  return (
    <div className="link-reader">
      <div className="search">
        <Link2 size={13} />
        <input className="input text" placeholder="https://www.webshop.nl/product/…" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Productlink" onKeyDown={(e) => e.key === 'Enter' && void read()} />
        <button type="button" className="btn small" disabled={busy} onClick={() => void read()}>
          {busy ? 'Ophalen…' : 'Gegevens ophalen'}
        </button>
      </div>
      {message && <p className="muted small">{message}</p>}
      <button type="button" className="link-btn small" onClick={() => setPasting(!pasting)}>
        <ClipboardPaste size={12} /> Paginabron plakken
      </button>
      {pasting && (
        <div className="paste-box">
          <p className="muted small">Open de productpagina, kies <em>Weergave → Ontwikkelaar → Toon bron</em> (Safari) of druk ⌥⌘U (Chrome), selecteer alles (⌘A), kopieer (⌘C) en plak hier.</p>
          <textarea className="input text" rows={4} value={html} onChange={(e) => setHtml(e.target.value)} aria-label="Paginabron" />
          <button type="button" className="btn small" disabled={!html.trim()} onClick={() => handle(parseProductHtml(html, url || 'https://onbekend.invalid/'), url)}>
            Gegevens uit bron lezen
          </button>
        </div>
      )}
    </div>
  );
}

export function FoundImages({ images, onAdd }: { images: string[]; onAdd: (url: string) => Promise<boolean> }) {
  const [state, setState] = useState<Record<string, 'busy' | 'ok' | 'fail'>>({});
  if (images.length === 0) return null;
  return (
    <div className="found-images">
      <h4>Foto’s op de pagina ({images.length})</h4>
      {images.slice(0, 8).map((u) => (
        <div key={u} className="found-image">
          <span className="small muted">{u.split('/').pop()?.slice(0, 48)}</span>
          {state[u] === 'ok' ? (
            <span className="ok small"><Check size={12} /> toegevoegd</span>
          ) : state[u] === 'fail' ? (
            <a className="small" href={u} target="_blank" rel="noreferrer">Downloaden lukte niet; open de foto</a>
          ) : (
            <button
              type="button"
              className="btn small"
              disabled={state[u] === 'busy'}
              onClick={async () => {
                setState((s) => ({ ...s, [u]: 'busy' }));
                const ok = await onAdd(u);
                setState((s) => ({ ...s, [u]: ok ? 'ok' : 'fail' }));
              }}
            >
              <Download size={12} /> Toevoegen
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

export function ProductEditorDialog() {
  const editing = useLibraryStore((s) => s.editing);
  const unit = useProjectStore((s) => s.project.settings.displayUnit);
  const [draft, setDraft] = useState<Product | null>(null);
  const [method, setMethod] = useState<Method | null>(null);
  const [tab, setTab] = useState<Tab>('details');
  const [link, setLink] = useState<LinkData | null>(null);

  useEffect(() => {
    if (!editing) return;
    setDraft(editing.product ? structuredClone(editing.product) : newProduct());
    setMethod(editing.product ? 'manual' : null);
    setTab('details');
    setLink(null);
  }, [editing]);

  if (!editing || !draft) return null;
  const isNew = !editing.product;
  const close = () => useLibraryStore.getState().closeEditor();
  const change = (p: Partial<Product>) => setDraft((d) => (d ? { ...d, ...p } : d));
  const read = new Set(draft.provenance.readFields);

  const start = (m: Method) => {
    setMethod(m);
    change({ provenance: { method: m, readFields: [], readAt: null } });
    setTab(m === 'photos' ? 'photos' : m === 'model' ? 'model' : 'details');
  };

  const applyLink = (data: LinkData, url: string) => {
    setLink(data);
    const p: Partial<Product> = { url };
    const fields: string[] = [];
    for (const f of ['name', 'brand', 'shop', 'color', 'material'] as const) if (data[f]) ((p[f] = data[f]!), fields.push(f));
    if (data.price !== undefined) ((p.price = data.price), fields.push('price'));
    if (data.currency) p.currency = data.currency;
    for (const f of ['width', 'depth', 'height'] as const) if (data[f]) ((p[f] = data[f]!), fields.push(f));
    p.provenance = { method: 'link', readFields: fields, readAt: new Date().toISOString() };
    change(p);
  };

  const addImageFromUrl = async (u: string) => {
    const res = await fetchExternal(u, 'blob');
    if (!res.ok || !(res.body instanceof Blob) || !/^image\/(png|jpeg|webp)/.test(res.body.type)) return false;
    const stored = await storeLibraryFile(res.body, u.split('/').pop() ?? 'foto', 'photo');
    setDraft((d) => (d ? { ...d, photos: [...d.photos, { assetId: stored.assetId, view: 'perspective', name: u.split('/').pop() ?? 'foto', mimeType: stored.mimeType, bytes: stored.bytes }] } : d));
    return true;
  };

  const save = async () => {
    const product = { ...draft, name: draft.name.trim() || 'Naamloos product' };
    await useLibraryStore.getState().save(product);
    // Staat het product al in het open project? Dan direct bijwerken.
    if (useProjectStore.getState().project.products.some((p) => p.id === product.id)) {
      useProjectStore.getState().syncProduct(useLibraryStore.getState().products.find((p) => p.id === product.id)!);
    }
    useStatusStore.getState().setMessage(`“${product.name}” is opgeslagen in je bibliotheek.`);
    close();
  };

  if (isNew && !method) {
    return (
      <Dialog title="Product toevoegen" onClose={close}>
        <div className="choices">
          {[
            { m: 'link' as Method, icon: <Link2 size={20} />, title: 'Productlink van een webshop', text: 'Gegevens die de webshop zelf publiceert worden uitgelezen. Wat ontbreekt, vul je aan.' },
            { m: 'photos' as Method, icon: <ImagePlus size={20} />, title: 'Productfoto’s uploaden', text: 'Foto’s per aanzicht en van materiaaldetails, plus de maten.' },
            { m: 'model' as Method, icon: <FileBox size={20} />, title: 'Bestaand 3D-model', text: 'GLB, glTF of OBJ met materialen en texturen.' },
            { m: 'manual' as Method, icon: <PencilRuler size={20} />, title: 'Handmatig samenstellen', text: 'Zelf naam, maten en een basisvorm invullen.' },
          ].map((c) => (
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

  return (
    <Dialog
      title={isNew ? 'Nieuw product' : `Product bewerken: ${editing.product!.name}`}
      onClose={close}
      wide
      footer={
        <>
          <span className="muted small">{draft.width && draft.depth && draft.height ? `${formatLength(draft.width, unit)} × ${formatLength(draft.depth, unit)} × ${formatLength(draft.height, unit)}` : 'Maten nog niet compleet: plaatsen kan pas met breedte, diepte en hoogte'}</span>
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
            ['photos', `Foto’s (${draft.photos.length})`],
            ['model', '3D-model'],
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
            {(method === 'link' || draft.url) && (
              <>
                <h4>Productlink</h4>
                <LinkReader initialUrl={draft.url} onRead={applyLink} />
              </>
            )}
            <h4>Product</h4>
            <Field label="Naam" read={read.has('name')}>
              <input className="input text" value={draft.name} onChange={(e) => change({ name: e.target.value })} aria-label="Productnaam" />
            </Field>
            <Field label="Categorie">
              <select className="mini-select" aria-label="Productcategorie" value={draft.category} onChange={(e) => change({ category: e.target.value as ProductCategory })}>
                {PRODUCT_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
            </Field>
            <Field label="Merk" read={read.has('brand')}>
              <input className="input text" value={draft.brand} onChange={(e) => change({ brand: e.target.value })} aria-label="Merk" />
            </Field>
            <Field label="Artikelnummer">
              <input className="input text" value={draft.sku} onChange={(e) => change({ sku: e.target.value })} placeholder="alleen als bekend" aria-label="Artikelnummer" />
            </Field>
            <Field label="Winkel" read={read.has('shop')}>
              <input className="input text" value={draft.shop} onChange={(e) => change({ shop: e.target.value })} aria-label="Winkel" />
            </Field>
            {method !== 'link' && !draft.url && (
              <Field label="Productlink">
                <input className="input text" value={draft.url} placeholder="https://" onChange={(e) => change({ url: e.target.value })} aria-label="Productlink" />
              </Field>
            )}
            <Field label="Prijs" read={read.has('price')}>
              <ValueInput
                ariaLabel="Prijs"
                value={draft.price}
                placeholder="onbekend"
                min={0}
                format={(v) => formatNumber(v, 2)}
                parse={parsePrice}
                suffix={draft.currency || 'EUR'}
                onCommit={(price) => change({ price })}
              />
            </Field>
          </div>
          <div>
            <h4>Werkelijke maten</h4>
            {(['width', 'depth', 'height'] as const).map((k) => (
              <Field key={k} label={k === 'width' ? 'Breedte' : k === 'depth' ? 'Diepte' : 'Hoogte'} read={read.has(k)}>
                <LengthInput ariaLabel={k === 'width' ? 'Productbreedte' : k === 'depth' ? 'Productdiepte' : 'Producthoogte'} value={draft[k]} placeholder="onbekend" min={0.005} max={20} onCommit={(v) => change({ [k]: v } as Partial<Product>)} />
              </Field>
            ))}
            <p className="muted small">Breedte is links-rechts gezien vanaf de voorkant, diepte voor-achter.</p>
            <h4>Uitvoering</h4>
            <Field label="Kleur" read={read.has('color')}>
              <input className="input text" value={draft.color} onChange={(e) => change({ color: e.target.value })} aria-label="Kleur" />
            </Field>
            <Field label="Materiaal" read={read.has('material')}>
              <input className="input text" value={draft.material} onChange={(e) => change({ material: e.target.value })} aria-label="Materiaal" />
            </Field>
            <Field label="Notities">
              <textarea className="input text" rows={3} value={draft.notes} onChange={(e) => change({ notes: e.target.value })} aria-label="Notities" />
            </Field>
            {link && <FoundImages images={link.images} onAdd={addImageFromUrl} />}
          </div>
        </div>
      )}
      {tab === 'photos' && <PhotoSection product={draft} onChange={change} />}
      {tab === 'model' && <ModelSection product={draft} onChange={change} startWithImport={method === 'model' && !draft.model} />}
    </Dialog>
  );
}
