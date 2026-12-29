import { useEffect, useRef, useState } from 'react';
import { FolderHeart, Plus } from 'lucide-react';
import { COLLECTION_SUGGESTIONS } from '../../model/collections';
import { useCollectionStore } from '../../store/collectionStore';

/** Filter op een persoonlijke collectie, met "nieuwe collectie". */
export function CollectionFilter({ kind, value, onChange }: { kind: 'product' | 'material'; value: string; onChange: (id: string) => void }) {
  const allCollections = useCollectionStore((s) => s.collections);
  const collections = allCollections.filter((c) => c.kind === kind);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const create = async () => {
    const c = await useCollectionStore.getState().create(name || COLLECTION_SUGGESTIONS[kind][0], kind);
    setAdding(false);
    setName('');
    onChange(c.id);
  };
  if (adding)
    return (
      <div className="coll-new">
        <input autoFocus className="input text" value={name} onChange={(e) => setName(e.target.value)} placeholder={COLLECTION_SUGGESTIONS[kind][0]} aria-label="Naam nieuwe collectie" onKeyDown={(e) => (e.key === 'Enter' ? void create() : e.key === 'Escape' && setAdding(false))} />
        <button type="button" className="btn small" onClick={() => void create()}>
          Maken
        </button>
      </div>
    );
  return (
    <select className="mini-select" value={value} onChange={(e) => (e.target.value === '__new' ? setAdding(true) : onChange(e.target.value))} aria-label="Collectie">
      <option value="">Alle collecties</option>
      {collections.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name} ({c.itemIds.length})
        </option>
      ))}
      <option value="__new">+ Nieuwe collectie…</option>
    </select>
  );
}

/** Knop op een kaart: in welke collecties zit dit item? */
export function CollectionMenu({ kind, itemId }: { kind: 'product' | 'material'; itemId: string }) {
  const allCollections = useCollectionStore((s) => s.collections);
  const collections = allCollections.filter((c) => c.kind === kind);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);
  const inAny = collections.some((c) => c.itemIds.includes(itemId));
  return (
    <div className="coll-menu" ref={ref}>
      <button type="button" className={`icon-btn${inAny ? ' on' : ''}`} onClick={() => setOpen(!open)} aria-label="Collecties" data-tip="Aan collectie toevoegen" aria-expanded={open}>
        <FolderHeart size={14} />
      </button>
      {open && (
        <div className="coll-pop" role="menu">
          {collections.map((c) => (
            <label key={c.id} className="check">
              <input type="checkbox" checked={c.itemIds.includes(itemId)} onChange={() => void useCollectionStore.getState().toggleItem(c.id, itemId)} aria-label={c.name} /> {c.name}
            </label>
          ))}
          <div className="coll-new">
            <input className="input text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nieuwe collectie" aria-label="Nieuwe collectie" onKeyDown={async (e) => e.key === 'Enter' && name.trim() && (await useCollectionStore.getState().create(name, kind, [itemId]), setName(''))} />
            <button type="button" className="icon-btn" aria-label="Collectie maken" disabled={!name.trim()} onClick={async () => (await useCollectionStore.getState().create(name, kind, [itemId]), setName(''))}>
              <Plus size={13} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function inCollection(collectionId: string, itemId: string): boolean {
  if (!collectionId) return true;
  return !!useCollectionStore.getState().collections.find((c) => c.id === collectionId)?.itemIds.includes(itemId);
}
