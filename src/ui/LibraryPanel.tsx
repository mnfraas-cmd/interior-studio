import { CollectionFilter, CollectionMenu, inCollection } from './project/CollectionControls';
import { useCollectionStore } from '../store/collectionStore';
import { useEffect, useState } from 'react';
import { Box, Copy, Heart, MousePointerClick, Package, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react';
import { formatLength, formatNumber } from '../core/units';
import { categoryLabel, hasDimensions, MODEL_SOURCE_LABELS, PRODUCT_CATEGORIES, type Product, type ProductCategory } from '../model/product';
import { askConfirm } from '../store/confirmStore';
import { filterProducts, useLibraryStore } from '../store/libraryStore';
import { useProjectStore } from '../store/projectStore';
import { useStatusStore } from '../store/projectActions';
import { useUiStore } from '../store/uiStore';
import { IconButton } from './IconButton';
import { editDesign } from './custom/customActions';
import { useCustomEditorStore } from '../store/customEditorStore';
import { Boxes } from 'lucide-react';
import { InfoTip } from './InfoTip';
import { useAssetUrl } from './useAssetUrl';

export const PRODUCT_DRAG_TYPE = 'application/x-interior-studio-product';

function Thumb({ product }: { product: Product }) {
  const photo = product.photos.find((p) => p.view === 'perspective') ?? product.photos.find((p) => p.view !== 'detail') ?? product.photos[0];
  const url = useAssetUrl(photo?.assetId);
  return <div className="thumb">{url ? <img src={url} alt="" draggable={false} /> : <Package size={20} />}</div>;
}

export function SourceBadge({ product }: { product: Product }) {
  const s = MODEL_SOURCE_LABELS[product.modelSource];
  return (
    <span className={`badge source-${product.modelSource}`} data-tip={s.note} data-tip-pos="top">
      {s.label}
    </span>
  );
}

function dims(p: Product, unit: 'mm' | 'cm' | 'm') {
  if (!hasDimensions(p)) return 'maten onbekend';
  return `${formatLength(p.width!, unit, false)} × ${formatLength(p.depth!, unit, false)} × ${formatLength(p.height!, unit, false)} ${unit}`;
}

function ProductCard({ product }: { product: Product }) {
  const unit = useProjectStore((s) => s.project.settings.displayUnit);
  const placingId = useUiStore((s) => s.placingProductId);
  const lib = useLibraryStore.getState();
  const placeable = hasDimensions(product);

  return (
    <li
      className={`product-card${placingId === product.id ? ' placing' : ''}`}
      draggable={placeable}
      onDragStart={(e) => {
        e.dataTransfer.setData(PRODUCT_DRAG_TYPE, product.id);
        e.dataTransfer.effectAllowed = 'copy';
      }}
    >
      <Thumb product={product} />
      <div className="info">
        <div className="title">
          <span className="name">{product.name || 'Naamloos product'}</span>
          <button type="button" className={`fav${product.favorite ? ' on' : ''}`} aria-label={product.favorite ? 'Uit favorieten' : 'Favoriet'} onClick={() => void lib.toggleFavorite(product.id)}>
            <Heart size={13} />
          </button>
        </div>
        <div className="meta">
          {[product.brand, product.price !== null ? `€ ${formatNumber(product.price, 2)}` : null].filter(Boolean).join(' · ') || categoryLabel(product.category)}
        </div>
        <div className="meta">{dims(product, unit)}</div>
        <SourceBadge product={product} />
        <div className="card-actions">
          <IconButton
            tip={placeable ? 'Plaatsen\nKlik daarna in de woning, of sleep de kaart naar de werkruimte' : 'Vul eerst breedte, diepte en hoogte in'}
            tipPos="top"
            disabled={!placeable}
            pressed={placingId === product.id}
            onClick={() => useUiStore.getState().startPlacing(placingId === product.id ? null : product.id)}
          >
            <MousePointerClick size={14} />
          </IconButton>
          <IconButton tip={product.model?.kind === 'custom' ? 'Ontwerp bewerken in de maatwerkeditor' : 'Bewerken'} tipPos="top" onClick={() => (product.model?.kind === 'custom' ? editDesign(product) : lib.openEditor(product))}>
            <Pencil size={14} />
          </IconButton>
          <CollectionMenu kind="product" itemId={product.id} />
          <IconButton tip="Dupliceren" tipPos="top" onClick={() => void lib.duplicate(product.id)}>
            <Copy size={14} />
          </IconButton>
          <IconButton
            tip="Verwijderen uit bibliotheek"
            tipPos="top"
            variant="danger"
            onClick={async () => {
              const ok = await askConfirm({
                title: 'Product verwijderen',
                message: `“${product.name}” wordt uit je bibliotheek verwijderd. Producten die al in een project staan, blijven daar staan.`,
                confirmLabel: 'Verwijderen',
                danger: true,
              });
              if (ok) await lib.remove(product.id);
            }}
          >
            <Trash2 size={14} />
          </IconButton>
        </div>
      </div>
    </li>
  );
}

/** Producten die in het project staan maar niet (meer) in de bibliotheek, bijvoorbeeld uit een geïmporteerd pakket. */
function ProjectOnlyProducts() {
  const projectProducts = useProjectStore((s) => s.project.products);
  const library = useLibraryStore((s) => s.products);
  const missing = projectProducts.filter((p) => !library.some((l) => l.id === p.id));
  if (missing.length === 0) return null;
  return (
    <div className="section">
      <h3 className="section-title">
        Alleen in dit project
        <InfoTip position="right" text="Deze producten zitten in het project (bijvoorbeeld uit een geïmporteerd pakket), maar niet in je bibliotheek." />
      </h3>
      {missing.map((p) => (
        <div key={p.id} className="underlay-row">
          <span className="grow">
            <span className="name">{p.name}</span>
          </span>
          <IconButton
            tip="Toevoegen aan bibliotheek"
            tipPos="left"
            onClick={async () => {
              await useLibraryStore.getState().save(p);
              useStatusStore.getState().setMessage(`“${p.name}” staat nu in je bibliotheek.`);
            }}
          >
            <Upload size={14} />
          </IconButton>
        </div>
      ))}
    </div>
  );
}

export function LibraryPanel() {
  const { products, loaded, error, query, category, favoritesOnly } = useLibraryStore();
  const lib = useLibraryStore.getState();
  useEffect(() => {
    if (!loaded) void lib.load();
  }, [loaded, lib]);
  const [collection, setCollection] = useState('');
  useCollectionStore((s) => s.collections);
  const list = filterProducts(products, query, category, favoritesOnly).filter((p) => inCollection(collection, p.id));

  return (
    <>
      <div className="section">
        <h3 className="section-title">
          Productbibliotheek
          <InfoTip position="right" text="Je eigen verzameling echte producten, los van projecten. Plaats een product met de plaatsknop of sleep het naar de werkruimte." />
        </h3>
        <button type="button" className="btn primary wide" style={{ marginTop: 0 }} onClick={() => useUiStore.getState().setDialog('product-studio')} data-tip="Via een webshoplink, foto's, een screenshot of een 3D-bestand" data-testid="open-product-studio">
          <Plus size={14} /> Product toevoegen
        </button>
        <button type="button" className="btn wide" onClick={() => lib.openEditor(null)}>
          <Pencil size={14} /> Producteditor (handmatig)
        </button>
        <button type="button" className="btn wide" onClick={() => useCustomEditorStore.getState().openChooser({})} data-tip="Kasten, tv-meubels, planken en eigen meubels ontwerpen op ware maat">
          <Boxes size={14} /> Maatwerk ontwerpen
        </button>
        <div className="search">
          <Search size={13} />
          <input className="input text" placeholder="Zoeken op naam, merk, kleur…" value={query} onChange={(e) => lib.setQuery(e.target.value)} aria-label="Producten zoeken" />
        </div>
        <div className="filter-row">
          <select className="mini-select" value={category} onChange={(e) => lib.setCategory(e.target.value as ProductCategory | 'all')} aria-label="Categorie">
            <option value="all">Alle categorieën</option>
            {PRODUCT_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label} ({products.filter((p) => p.category === c.id).length})
              </option>
            ))}
          </select>
          <IconButton tip="Alleen favorieten" pressed={favoritesOnly} onClick={() => lib.setFavoritesOnly(!favoritesOnly)}>
            <Heart size={14} />
          </IconButton>
        </div>
        <div className="filter-row">
          <CollectionFilter kind="product" value={collection} onChange={setCollection} />
        </div>
      </div>
      {error && <div className="dialog-error">{error}</div>}
      {loaded && products.length === 0 && (
        <div className="empty-note">
          <Box size={16} /> Je bibliotheek is nog leeg. Voeg een product toe via een webshoplink, foto’s, een 3D-model of handmatig.
        </div>
      )}
      {products.length > 0 && list.length === 0 && <div className="empty-note">Geen producten gevonden met deze filters.</div>}
      <ul className="product-list">
        {list.map((p) => (
          <ProductCard key={p.id} product={p} />
        ))}
      </ul>
      <ProjectOnlyProducts />
    </>
  );
}
