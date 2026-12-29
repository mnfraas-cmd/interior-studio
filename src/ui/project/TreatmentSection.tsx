import { Blinds } from 'lucide-react';
import { defaultTreatment, TREATMENT_TYPES, type TreatmentType, type WindowTreatment } from '../../model/planning';
import type { OpeningElement } from '../../model/types';
import { useMaterialStore } from '../../store/materialStore';
import { useProjectStore } from '../../store/projectStore';
import { LengthInput } from '../LengthInput';

const FABRIC_CATEGORIES = ['curtain', 'upholstery', 'velvet', 'linen', 'boucle', 'other'];

/** Raambekleding bij een raam of deur (per ontwerpvariant). */
export function TreatmentSection({ opening }: { opening: OpeningElement }) {
  const t = opening.treatment ?? null;
  const library = useMaterialStore((s) => s.materials);
  const projectMats = useProjectStore((s) => s.project.materials);
  const fabrics = [...projectMats, ...library.filter((m) => !projectMats.some((p) => p.id === m.id))].filter((m) => FABRIC_CATEGORIES.includes(m.category));
  const set = (next: WindowTreatment | null, label?: string, materialId?: string | null) => {
    const material = materialId ? fabrics.find((m) => m.id === materialId) ?? null : null;
    useProjectStore.getState().setTreatment(opening.id, next, material, label);
  };
  const patch = (p: Partial<WindowTreatment>, label = 'Raambekleding wijzigen') => t && set({ ...t, ...p }, label, p.materialId);
  return (
    <div className="section">
      <h3 className="section-title">
        <Blinds size={12} /> Raambekleding
      </h3>
      <div className="field-row">
        <label>Soort</label>
        <select
          value={t?.type ?? ''}
          onChange={(e) => {
            const v = e.target.value as TreatmentType | '';
            if (!v) set(null, 'Raambekleding verwijderen');
            else set(t ? { ...defaultTreatment(v), color: t.color, materialId: t.materialId, price: t.price, priceStatus: t.priceStatus, url: t.url, shop: t.shop } : defaultTreatment(v), 'Raambekleding kiezen', t?.materialId);
          }}
          aria-label="Soort raambekleding"
        >
          <option value="">Geen</option>
          {TREATMENT_TYPES.map((x) => (
            <option key={x.id} value={x.id}>{x.label}</option>
          ))}
        </select>
      </div>
      {t && (
        <>
          <div className="field-row">
            <label>Naam</label>
            <input className="input text" value={t.name} onChange={(e) => patch({ name: e.target.value }, 'Naam raambekleding')} aria-label="Naam raambekleding" />
          </div>
          <div className="field-row">
            <label>Stof</label>
            <select value={t.materialId ?? ''} onChange={(e) => patch({ materialId: e.target.value || null }, 'Stof raambekleding')} aria-label="Stof of afwerking">
              <option value="">Alleen kleur</option>
              {fabrics.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          </div>
          {!t.materialId && (
            <div className="field-row">
              <label>Kleur</label>
              <input type="color" value={t.color} onChange={(e) => patch({ color: e.target.value }, 'Kleur raambekleding')} aria-label="Kleur raambekleding" />
            </div>
          )}
          <div className="field-row">
            <label>Ophanging</label>
            <select value={t.mount} onChange={(e) => patch({ mount: e.target.value as WindowTreatment['mount'] }, 'Ophanging')} aria-label="Ophanging">
              <option value="plafond">Aan het plafond</option>
              <option value="boven-kozijn">Boven het kozijn</option>
              <option value="in-dag">In de dag (binnen het kozijn)</option>
            </select>
          </div>
          {t.mount !== 'in-dag' && (
            <div className="field-row">
              <label>Overlap</label>
              <LengthInput value={t.overlap} min={0} max={1} onCommit={(overlap) => patch({ overlap }, 'Overlap')} ariaLabel="Overlap aan weerszijden" />
            </div>
          )}
          {TREATMENT_TYPES.find((x) => x.id === t.type)?.fabric && (
            <div className="field-row">
              <label>Plooifactor</label>
              <input type="number" min={1} max={3.5} step={0.1} value={t.fullness} onChange={(e) => patch({ fullness: Math.min(3.5, Math.max(1, Number(e.target.value) || 2)) }, 'Plooifactor')} aria-label="Plooifactor" />
            </div>
          )}
          <div className="field-row">
            <label>Open</label>
            <input type="range" min={0} max={1} step={0.05} value={t.open} onChange={(e) => patch({ open: Number(e.target.value) }, 'Raambekleding open/dicht')} aria-label="Hoe ver open" />
          </div>
          <div className="field-row">
            <label>Prijs (€)</label>
            <input type="number" min={0} step={1} value={t.price ?? ''} placeholder="onbekend" onChange={(e) => patch({ price: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) }, 'Prijs raambekleding')} aria-label="Prijs raambekleding per stuk" />
            <select value={t.priceStatus} onChange={(e) => patch({ priceStatus: e.target.value as WindowTreatment['priceStatus'] }, 'Prijsstatus')} aria-label="Prijsstatus raambekleding">
              <option value="schatting">Schatting</option>
              <option value="definitief">Definitief</option>
            </select>
          </div>
          <div className="field-row">
            <label>Leverancier</label>
            <input className="input text" value={t.shop} onChange={(e) => patch({ shop: e.target.value }, 'Leverancier')} aria-label="Leverancier raambekleding" />
          </div>
          <div className="field-row">
            <label>Link</label>
            <input className="input text" value={t.url} onChange={(e) => patch({ url: e.target.value }, 'Link')} aria-label="Productlink raambekleding" placeholder="https://" />
          </div>
          <p className="muted small">Zonder prijs schat het budget de stofkosten uit de stofprijs per meter (zonder confectie), als die bekend is.</p>
        </>
      )}
    </div>
  );
}
