import { useRef, useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { PHOTO_VIEWS, type Product, type PhotoView } from '../../model/product';
import { storeLibraryFile } from '../../store/libraryStore';
import { IconButton } from '../IconButton';
import { useAssetUrl } from '../useAssetUrl';

export const PHOTO_ACCEPT = '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp';
const OK_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

function Photo({ assetId, view, onView, onRemove }: { assetId: string; view: PhotoView; onView: (v: PhotoView) => void; onRemove: () => void }) {
  const url = useAssetUrl(assetId);
  return (
    <div className="photo">
      <div className="photo-img">{url ? <img src={url} alt="" /> : null}</div>
      <div className="photo-bar">
        <select className="mini-select" value={view} onChange={(e) => onView(e.target.value as PhotoView)} aria-label="Aanzicht">
          {PHOTO_VIEWS.map((v) => (
            <option key={v.id} value={v.id}>{v.label}</option>
          ))}
        </select>
        <IconButton tip="Foto verwijderen" tipPos="top" variant="danger" onClick={onRemove}>
          <Trash2 size={13} />
        </IconButton>
      </div>
    </div>
  );
}

/** Productfoto's per aanzicht; de bestanden worden lokaal bewaard. */
export function PhotoSection({ product, onChange }: { product: Product; onChange: (p: Partial<Product>) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [view, setView] = useState<PhotoView>('perspective');
  const [error, setError] = useState<string | null>(null);

  const add = async (files: FileList | null) => {
    if (!files) return;
    setError(null);
    const added = [];
    for (const file of Array.from(files)) {
      if (!OK_TYPES.includes(file.type)) {
        setError(`“${file.name}” is geen PNG, JPG of WebP en is overgeslagen.`);
        continue;
      }
      const stored = await storeLibraryFile(file, file.name, 'photo');
      if (!stored.persisted) setError('Lokale opslag is niet beschikbaar: foto’s blijven alleen bewaard tot je de pagina sluit.');
      added.push({ assetId: stored.assetId, view, name: file.name, mimeType: stored.mimeType, bytes: stored.bytes });
    }
    onChange({ photos: [...product.photos, ...added] });
  };

  return (
    <div>
      <div className="photo-grid">
        {product.photos.map((ph, i) => (
          <Photo
            key={ph.assetId + i}
            assetId={ph.assetId}
            view={ph.view}
            onView={(v) => onChange({ photos: product.photos.map((x, j) => (j === i ? { ...x, view: v } : x)) })}
            onRemove={() => onChange({ photos: product.photos.filter((_, j) => j !== i) })}
          />
        ))}
        <button type="button" className="photo add" onClick={() => input.current?.click()}>
          <ImagePlus size={22} />
          <span>Foto’s toevoegen</span>
        </button>
      </div>
      <div className="field-row" style={{ marginTop: 8 }}>
        <label>Aanzicht nieuwe foto’s</label>
        <select className="mini-select" value={view} onChange={(e) => setView(e.target.value as PhotoView)}>
          {PHOTO_VIEWS.map((v) => (
            <option key={v.id} value={v.id}>{v.label}</option>
          ))}
        </select>
      </div>
      <p className="muted small">PNG, JPG of WebP. Kies “Materiaaldetail” voor close-ups van stof, hout of andere texturen.</p>
      {error && <div className="dialog-error">{error}</div>}
      <input ref={input} type="file" multiple accept={PHOTO_ACCEPT} hidden onChange={(e) => { void add(e.target.files); e.target.value = ''; }} />
    </div>
  );
}
