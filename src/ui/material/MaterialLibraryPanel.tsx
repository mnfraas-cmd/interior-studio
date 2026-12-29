import { useState } from 'react';
import { CollectionFilter, CollectionMenu, inCollection } from '../project/CollectionControls';
import { useCollectionStore } from '../../store/collectionStore';
import { Brush, Calculator, Copy, Heart, Pencil, Plus, Search, Trash2 , LayoutGrid, Layers, Wallpaper} from 'lucide-react';
import { formatLength } from '../../core/units';
import { MATERIAL_CATEGORIES, PLANK_CATEGORIES, TILE_CATEGORIES, materialCategoryLabel, textureScaleKnown, type Material, type MaterialCategory } from '../../model/materials';
import { askConfirm } from '../../store/confirmStore';
import { filterMaterials, useMaterialStore } from '../../store/materialStore';
import { useProjectStore } from '../../store/projectStore';
import { useUiStore } from '../../store/uiStore';
import { IconButton } from '../IconButton';
import { InfoTip } from '../InfoTip';
import { MATERIAL_DRAG_TYPE } from '../materialActions';
import { MaterialThumb } from './MaterialSwatch';
import { wallpaperChecks } from '../../core/wallpaper';

function sizeLine(m: Material, unit: 'mm' | 'cm' | 'm'): string {
  if (m.wallpaper?.rollWidth) return `rol ${formatLength(m.wallpaper.rollWidth, unit)}${m.wallpaper.patternRepeat ? ` · rapport ${formatLength(m.wallpaper.patternRepeat, unit)}` : ''}`;
  if (m.layout && m.layout.width > 0 && m.layout.length > 0) return `${formatLength(m.layout.length, unit, false)} × ${formatLength(m.layout.width, unit)}`;
  if (m.mural?.totalWidth && m.mural.totalHeight) return `${formatLength(m.mural.totalWidth, unit, false)} × ${formatLength(m.mural.totalHeight, unit)}`;
  if (m.paint?.colorRefs.length) return m.paint.colorRefs.map((r) => `${r.system} ${r.code}`).join(' · ');
  if (m.texture?.width && m.texture.height) return `textuur ${formatLength(m.texture.width, unit, false)} × ${formatLength(m.texture.height, unit)}`;
  return m.color;
}

function MaterialCard({ material }: { material: Material }) {
  const unit = useProjectStore((s) => s.project.settings.displayUnit);
  const painting = useUiStore((s) => s.paintMaterialId === material.id);
  const lib = useMaterialStore.getState();
  return (
    <li
      className={`material-card${painting ? ' placing' : ''}`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(MATERIAL_DRAG_TYPE, material.id);
        e.dataTransfer.effectAllowed = 'copy';
      }}
      data-tip={'Sleep naar een wandzijde, vloer, plafond, maatwerkobject of meubelonderdeel'}
      data-tip-pos="right"
    >
      <MaterialThumb material={material} size="large" />
      <div className="info">
        <div className="title">
          <span className="name">{material.name}</span>
          <button type="button" className={`fav${material.favorite ? ' on' : ''}`} aria-label={material.favorite ? 'Uit favorieten' : 'Favoriet'} onClick={() => void lib.toggleFavorite(material.id)}>
            <Heart size={13} />
          </button>
        </div>
        <div className="meta">{[materialCategoryLabel(material.category), material.brand].filter(Boolean).join(' · ')}</div>
        <div className="meta">{sizeLine(material, unit)}</div>
        {!textureScaleKnown(material) && <span className="badge warn">maat onbekend</span>}
        {textureScaleKnown(material) && wallpaperChecks(material).length > 0 && (
          <span className="badge warn" data-tip={wallpaperChecks(material).join('\n')}>controleer maten</span>
        )}
        <div className="card-actions">
          <IconButton tip={'Toepassen\nKlik daarna op een oppervlak'} tipPos="top" pressed={painting} onClick={() => useUiStore.getState().startPainting(painting ? null : material.id)}>
            <Brush size={14} />
          </IconButton>
          {[...PLANK_CATEGORIES, ...TILE_CATEGORIES, 'carpet', 'rug'].includes(material.category) && (
            <IconButton tip={'Op ruimtes leggen\nEén, meerdere of de hele verdieping'} tipPos="top" onClick={() => lib.setApplyFloor(material.id)}>
              <LayoutGrid size={14} />
            </IconButton>
          )}
          <IconButton tip="Bewerken" tipPos="top" onClick={() => lib.openEditor(material)}>
            <Pencil size={14} />
          </IconButton>
          <CollectionMenu kind="material" itemId={material.id} />
          <IconButton tip="Dupliceren" tipPos="top" onClick={() => void lib.duplicate(material.id)}>
            <Copy size={14} />
          </IconButton>
          <IconButton
            tip="Uit bibliotheek verwijderen"
            tipPos="top"
            onClick={async () => {
              const ok = await askConfirm({
                title: 'Materiaal verwijderen',
                message: `“${material.name}” uit je bibliotheek verwijderen? Projecten die het gebruiken houden hun eigen kopie.`,
                confirmLabel: 'Verwijderen',
                danger: true,
              });
              if (ok) void lib.remove(material.id);
            }}
          >
            <Trash2 size={14} />
          </IconButton>
        </div>
      </div>
    </li>
  );
}

export function MaterialLibraryPanel() {
  const { materials, loaded, error, query, category, favoritesOnly } = useMaterialStore();
  const showCeilings = useUiStore((s) => s.showCeilings);
  const [collection, setCollection] = useState('');
  useCollectionStore((s) => s.collections);
  const list = filterMaterials(materials, query, category, favoritesOnly).filter((m) => inCollection(collection, m.id));
  const counts = new Map<string, number>();
  for (const m of materials) counts.set(m.category, (counts.get(m.category) ?? 0) + 1);

  return (
    <div className="section library">
      <h3 className="section-title">
        Materialenbibliotheek
        <InfoTip position="right" text="Je eigen materialen, voor al je projecten. Sleep een materiaal naar een oppervlak, of klik op het penseel en daarna op een oppervlak. Een project bewaart een eigen kopie." />
      </h3>
      <div className="button-row left wrap">
        <button type="button" className="btn small primary" onClick={() => useUiStore.getState().setDialog('material-studio')} data-testid="open-material-studio" data-tip="Material Studio: van foto of webshoplink naar materiaal op ware grootte">
          <Plus size={13} /> Materiaal toevoegen
        </button>
        <button type="button" className="btn small" onClick={() => useMaterialStore.getState().openEditor(null, category === 'all' ? undefined : category)} data-tip="Alle velden zelf invullen in de materiaaleditor">
          Handmatig
        </button>
        <button type="button" className="btn small" onClick={() => useUiStore.getState().setDialog('calculator')} data-tip="Rollen, tegels, planken, verf en kosten per ruimte">
          <Calculator size={13} /> Calculator
        </button>
      </div>
      <div className="button-row left wrap">
        <button type="button" className="btn small" onClick={() => useMaterialStore.getState().setWizard('floor')} data-tip="Van een foto van een vloerstaal naar een vloer op ware grootte">
          <Layers size={13} /> Vloer uit staal
        </button>
        <button type="button" className="btn small" onClick={() => useMaterialStore.getState().setWizard('wallpaper')} data-tip="Behang met rolbreedte, rapport en aansluiting in een paar stappen">
          <Wallpaper size={13} /> Behang-wizard
        </button>
      </div>
      <div className="search">
        <Search size={13} />
        <input className="input text" placeholder="Zoeken op naam, merk, code…" value={query} onChange={(e) => useMaterialStore.getState().setQuery(e.target.value)} aria-label="Materialen zoeken" />
      </div>
      <div className="filter-row">
        <select className="mini-select" aria-label="Filter op categorie" value={category} onChange={(e) => useMaterialStore.getState().setCategory(e.target.value as MaterialCategory | 'all')}>
          <option value="all">Alle categorieën ({materials.length})</option>
          {MATERIAL_CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label} ({counts.get(c.id) ?? 0})
            </option>
          ))}
        </select>
        <IconButton tip="Alleen favorieten" pressed={favoritesOnly} onClick={() => useMaterialStore.getState().setFavoritesOnly(!favoritesOnly)}>
          <Heart size={14} />
        </IconButton>
      </div>
      <div className="filter-row">
        <CollectionFilter kind="material" value={collection} onChange={setCollection} />
      </div>
      <label className="check small">
        <input type="checkbox" checked={showCeilings} onChange={() => useUiStore.getState().toggleCeilings()} /> Plafonds tonen (in 3D, van onderaf zichtbaar)
      </label>
      {error && <p className="error-note">{error}</p>}
      {loaded && materials.length === 0 && <p className="empty-note">Nog geen materialen. Voeg je eerste behang, verf, vloer of tegel toe.</p>}
      {loaded && materials.length > 0 && list.length === 0 && <p className="empty-note">Geen materialen gevonden.</p>}
      <ul className="material-list">
        {list.map((m) => (
          <MaterialCard key={m.id} material={m} />
        ))}
      </ul>
    </div>
  );
}
