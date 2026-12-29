import { useState } from 'react';
import { create } from 'zustand';
import { Layers3 } from 'lucide-react';
import type { copyToVariants } from '../../model/variants';
import { useStatusStore } from '../../store/projectActions';
import { useProjectStore } from '../../store/projectStore';
import { Dialog } from '../Dialog';

type What = Parameters<typeof copyToVariants>[1];

const useCopy = create<{ req: { what: What; label: string } | null; open: (what: What, label: string) => void; close: () => void }>()((set) => ({
  req: null,
  open: (what, label) => set({ req: { what, label } }),
  close: () => set({ req: null }),
}));

export const openCopyToVariants = (what: What, label: string) => useCopy.getState().open(what, label);

/** Kopieert een meubel, maatwerk, lamp of de afwerking van een oppervlak naar andere varianten. */
export function CopyToVariantsDialog() {
  const req = useCopy((s) => s.req);
  return req ? <Panel what={req.what} label={req.label} /> : null;
}

function Panel({ what, label }: { what: What; label: string }) {
  const variants = useProjectStore((s) => s.project.variants);
  const active = useProjectStore((s) => s.project.activeVariantId);
  const others = variants.filter((v) => v.id !== active);
  const [chosen, setChosen] = useState<Set<string>>(new Set(others.map((v) => v.id)));
  const close = () => useCopy.getState().close();
  const go = () => {
    const r = useProjectStore.getState().copyToVariants(what, [...chosen], `${label} naar ${chosen.size} variant(en) kopiëren`);
    useStatusStore.getState().setMessage(`${label}: ${r.copied} keer gekopieerd.${r.skipped.length ? ` Overgeslagen: ${r.skipped.join('; ')}.` : ''}`);
    close();
  };
  return (
    <Dialog
      title="Naar andere varianten kopiëren"
      onClose={close}
      footer={
        <>
          <span className="spacer" />
          <button type="button" className="btn" onClick={close}>
            Annuleren
          </button>
          <button type="button" className="btn primary" disabled={!chosen.size} onClick={go}>
            Kopiëren
          </button>
        </>
      }
    >
      <div className="copy-variants">
        <p>
          <Layers3 size={13} /> <strong>{label}</strong> kopiëren naar:
        </p>
        {others.length === 0 && <p className="muted">Er is nog maar één variant. Maak eerst een variant aan bij Project → Ontwerpvarianten.</p>}
        {others.map((v) => (
          <label key={v.id} className="check">
            <input type="checkbox" checked={chosen.has(v.id)} onChange={() => setChosen((s) => (s.has(v.id) ? new Set([...s].filter((x) => x !== v.id)) : new Set([...s, v.id])))} aria-label={v.name} /> {v.name}
          </label>
        ))}
        <p className="muted small">Een meubel of lamp wordt als nieuw exemplaar toegevoegd (op dezelfde plek). Afwerking komt op hetzelfde oppervlak; bestaat dat oppervlak niet in een variant met een eigen plattegrond, dan wordt het overgeslagen.</p>
      </div>
    </Dialog>
  );
}

export function CopyToVariantsButton({ what, label }: { what: What; label: string }) {
  const count = useProjectStore((s) => s.project.variants.length);
  if (count < 2) return null;
  return (
    <button type="button" className="btn small wide" onClick={() => openCopyToVariants(what, label)}>
      <Layers3 size={13} /> Naar varianten kopiëren
    </button>
  );
}
