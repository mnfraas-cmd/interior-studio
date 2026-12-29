import { useMemo, useState } from 'react';
import { create } from 'zustand';
import { AlertTriangle, CheckCircle2, Repeat, Search } from 'lucide-react';
import { placementConflicts, replacedElement, type AnchorMode } from '../../core/replace';
import { categoryLabel, type Product } from '../../model/product';
import type { FurnitureElement } from '../../model/types';
import { useCollectionStore } from '../../store/collectionStore';
import { useLibraryStore } from '../../store/libraryStore';
import { useStatusStore } from '../../store/projectActions';
import { useProjectStore } from '../../store/projectStore';
import { Dialog } from '../Dialog';
import { AssetImg, euro } from './common';

const useReplace = create<{ id: string | null; open: (id: string) => void; close: () => void }>()((set) => ({ id: null, open: (id) => set({ id }), close: () => set({ id: null }) }));
export const openReplace = (furnitureId: string) => useReplace.getState().open(furnitureId);

/** Een geplaatst product snel vervangen door een alternatief, met controle of het past. */
export function ReplaceProductDialog() {
  const id = useReplace((s) => s.id);
  const f = useProjectStore((s) => s.project.elements.find((e): e is FurnitureElement => e.id === id && e.type === 'furniture'));
  return f ? <Panel f={f} /> : null;
}

function Panel({ f }: { f: FurnitureElement }) {
  const project = useProjectStore((s) => s.project);
  const library = useLibraryStore((s) => s.products);
  const allCollections = useCollectionStore((s) => s.collections);
  const collections = allCollections.filter((c) => c.kind === 'product');
  const current = project.products.find((p) => p.id === f.productId);
  const altIds = Object.entries(project.orders).filter(([k]) => k.startsWith(`p:${f.productId}:`)).flatMap(([, o]) => o.alternatives);
  const [scope, setScope] = useState<string>(altIds.length ? '__alt' : '__cat');
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<string | null>(null);
  const [anchor, setAnchor] = useState<AnchorMode>('back');
  const [keepRotation, setKeepRotation] = useState(true);
  const close = () => useReplace.getState().close();
  const all = useMemo(() => [...library, ...project.products.filter((p) => !library.some((l) => l.id === p.id))].filter((p) => p.id !== f.productId), [library, project.products, f.productId]);
  const list = all.filter((p) => {
    if (q && !`${p.name} ${p.brand}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (scope === '__alt') return altIds.includes(p.id);
    if (scope === '__cat') return !current || p.category === current.category;
    if (scope === '__all') return true;
    return collections.find((c) => c.id === scope)?.itemIds.includes(p.id);
  });
  const chosen = all.find((p) => p.id === pick) ?? null;
  const next = chosen ? replacedElement(f, chosen, { anchor, keepRotation }) : null;
  const floor = project.floors.find((x) => x.id === f.floorId);
  const conflicts = next ? placementConflicts(next, project.elements, floor?.height ?? 2.6) : [];
  const before = placementConflicts(f, project.elements, floor?.height ?? 2.6);

  const go = () => {
    if (!next || !chosen) return;
    useProjectStore.getState().replaceFurniture(next, chosen, `${f.name} vervangen door ${chosen.name}`);
    useStatusStore.getState().setMessage(conflicts.length ? `Vervangen door “${chosen.name}”. Let op: ${conflicts.join(', ')}.` : `Vervangen door “${chosen.name}” (${Math.round(chosen.width! * 100)} × ${Math.round(chosen.depth! * 100)} cm); het past.`);
    close();
  };

  return (
    <Dialog
      title={`${f.name} vervangen`}
      onClose={close}
      wide
      footer={
        <>
          {next && (conflicts.length ? <span className="warn-text"><AlertTriangle size={13} /> {conflicts.join(' · ')}</span> : <span className="ok-text"><CheckCircle2 size={13} /> Past op deze plek</span>)}
          <span className="spacer" />
          <button type="button" className="btn" onClick={close}>
            Annuleren
          </button>
          <button type="button" className="btn primary" disabled={!next} onClick={go}>
            <Repeat size={13} /> {conflicts.length ? 'Toch vervangen' : 'Vervangen'}
          </button>
        </>
      }
    >
      <div className="replace">
        <div className="replace-list">
          <div className="pp-filters">
            <select value={scope} onChange={(e) => setScope(e.target.value)} aria-label="Waaruit kiezen">
              {altIds.length > 0 && <option value="__alt">Alternatieven op de boodschappenlijst</option>}
              <option value="__cat">Zelfde categorie{current ? ` (${categoryLabel(current.category)})` : ''}</option>
              <option value="__all">Hele bibliotheek</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>Collectie: {c.name}</option>
              ))}
            </select>
            <label className="pp-search">
              <Search size={12} />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Zoeken" aria-label="Alternatief zoeken" />
            </label>
          </div>
          <ul>
            {list.map((p: Product) => (
              <li key={p.id}>
                <button type="button" className={pick === p.id ? 'on' : ''} onClick={() => setPick(p.id)} disabled={!p.width || !p.depth || !p.height}>
                  <AssetImg id={p.photos[0]?.assetId} alt={p.name} />
                  <span>
                    <strong>{p.name}</strong>
                    <em>
                      {p.width && p.depth && p.height ? `${Math.round(p.width * 100)} × ${Math.round(p.depth * 100)} × ${Math.round(p.height * 100)} cm` : 'maten onbekend — kan niet geplaatst worden'} · {euro(p.price)}
                    </em>
                  </span>
                </button>
              </li>
            ))}
            {list.length === 0 && <li className="muted small">Geen producten. Voeg alternatieven toe op de boodschappenlijst of maak een collectie in de productbibliotheek.</li>}
          </ul>
        </div>
        <div className="replace-opts">
          <h4>Nu</h4>
          <p>
            {current?.name ?? f.name} · {Math.round(f.width * 100)} × {Math.round(f.depth * 100)} × {Math.round(f.height * 100)} cm · {euro(current?.price ?? null)}
          </p>
          {before.length > 0 && <p className="muted small">Bestaande opmerkingen: {before.join(', ')}</p>}
          <h4>Plaatsing</h4>
          <label className="check">
            <input type="radio" name="anchor" checked={anchor === 'back'} onChange={() => setAnchor('back')} /> Achterkant op dezelfde plek (tegen de muur)
          </label>
          <label className="check">
            <input type="radio" name="anchor" checked={anchor === 'center'} onChange={() => setAnchor('center')} /> Midden op dezelfde plek
          </label>
          <label className="check">
            <input type="checkbox" checked={keepRotation} onChange={(e) => setKeepRotation(e.target.checked)} /> Oriëntatie behouden
          </label>
          {chosen && next && (
            <>
              <h4>Nieuw</h4>
              <p>
                {chosen.name} · {Math.round(next.width * 100)} × {Math.round(next.depth * 100)} × {Math.round(next.height * 100)} cm · {euro(chosen.price)}
              </p>
              <p className="muted small">
                Verschil: breedte {Math.round((next.width - f.width) * 100)} cm, diepte {Math.round((next.depth - f.depth) * 100)} cm, hoogte {Math.round((next.height - f.height) * 100)} cm. Aangepaste kleuren of materialen van het oude product vervallen.
              </p>
              {conflicts.length > 0 ? (
                <ul className="warn-list" data-testid="replace-conflicts">
                  {conflicts.map((c) => (
                    <li key={c}>
                      <AlertTriangle size={12} /> {c}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="ok-text" data-testid="replace-ok">
                  <CheckCircle2 size={13} /> Geen botsingen met muren, ramen, deuren of andere meubels.
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
