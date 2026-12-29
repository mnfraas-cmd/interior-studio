import { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Eye, Layers3, Lock, Plus, Star, Trash2, Unlock } from 'lucide-react';
import { computeBudget, placedProducts } from '../../core/planning';
import { planToCanvas } from '../../core/planDrawing';
import { VARIANT_SUGGESTIONS, variantState, type DesignVariant } from '../../model/variants';
import { askConfirm } from '../../store/confirmStore';
import { useStatusStore } from '../../store/projectActions';
import { useProjectStore } from '../../store/projectStore';
import { useActiveFloor } from '../../store/selectors';
import { useUiStore } from '../../store/uiStore';
import { AssetImg, PageHeader, euro0 } from './common';

function PlanThumb({ variantId }: { variantId: string }) {
  const project = useProjectStore((s) => s.project);
  const floor = useActiveFloor();
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const st = variantState(project, variantId);
    planToCanvas(ref.current, { kind: 'furnished', floorId: floor.id, elements: st.elements, lights: st.lights, products: project.products, materials: project.materials, floorColors: true }, '#fbfaf7');
  }, [project, variantId, floor.id]);
  return <canvas ref={ref} width={520} height={320} className="variant-thumb" aria-label="Plattegrond van deze variant" />;
}

function VariantCard({ v }: { v: DesignVariant }) {
  const project = useProjectStore((s) => s.project);
  const active = project.activeVariantId === v.id;
  const [name, setName] = useState(v.name);
  useEffect(() => setName(v.name), [v.name]);
  const stats = useMemo(() => {
    const lines = placedProducts(project, v.id);
    const b = computeBudget(project, v.id);
    const st = variantState(project, v.id);
    return { products: lines.reduce((s, l) => s + l.placed, 0), cost: b.expectedWithContingency, missing: b.missingPrice.length, lights: st.lights.length, cameras: st.cameras.length };
  }, [project, v.id]);
  const render = [...project.renders].reverse().find((r) => r.variantId === v.id);
  const store = useProjectStore.getState();

  return (
    <article className={`variant-card${active ? ' active' : ''}${v.final ? ' final' : ''}`} data-testid={`variant-${v.name}`}>
      <div className="vc-image">{render ? <AssetImg id={render.assetId} alt={`Render ${v.name}`} className="variant-thumb" /> : <PlanThumb variantId={v.id} />}</div>
      <div className="vc-body">
        <div className="vc-title">
          <input
            className="vc-name"
            value={name}
            aria-label={`Naam van variant ${v.name}`}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => (name.trim() && name !== v.name ? store.renameVariant(v.id, name) : setName(v.name))}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
          <div className="vc-badges">
            {active && <span className="badge on">Actief</span>}
            {v.final && <span className="badge final">★ Definitief</span>}
            <span className="badge" title={v.ownArchitecture ? 'Bouwkundige wijzigingen gelden alleen voor deze variant' : 'Muren, ramen en deuren worden gedeeld met andere varianten'}>
              {v.ownArchitecture ? 'Eigen plattegrond' : 'Gedeelde plattegrond'}
            </span>
          </div>
        </div>
        <dl className="vc-stats">
          <div>
            <dt>Producten</dt>
            <dd>{stats.products}</dd>
          </div>
          <div>
            <dt>Verwachte kosten</dt>
            <dd>
              {euro0(stats.cost)}
              {stats.missing > 0 && <em title="Posten zonder prijs tellen niet mee"> +{stats.missing} zonder prijs</em>}
            </dd>
          </div>
          <div>
            <dt>Lampen · camera's</dt>
            <dd>
              {stats.lights} · {stats.cameras}
            </dd>
          </div>
        </dl>
        <textarea className="vc-notes" placeholder="Notitie bij dit concept (sfeer, uitgangspunten)…" defaultValue={v.notes} onBlur={(e) => e.target.value !== v.notes && store.setVariantNotes(v.id, e.target.value)} aria-label={`Notitie bij ${v.name}`} rows={2} />
        <div className="vc-actions">
          {!active ? (
            <button type="button" className="btn small primary" onClick={() => store.switchVariant(v.id)}>
              <Eye size={13} /> Openen
            </button>
          ) : (
            <button type="button" className="btn small" onClick={() => useUiStore.getState().setWorkspace('inrichten')}>
              <Eye size={13} /> Ontwerpen
            </button>
          )}
          <button
            type="button"
            className="btn small"
            onClick={() => {
              const id = store.createVariant(`${v.name} (kopie)`, 'duplicate', v.id);
              useStatusStore.getState().setMessage(`Kopie gemaakt en geopend. Wijzigingen blijven in deze kopie.`);
              void id;
            }}
          >
            <Copy size={13} /> Dupliceren
          </button>
          <button type="button" className={`btn small${v.final ? ' on' : ''}`} onClick={() => store.setFinalVariant(v.final ? null : v.id)} aria-pressed={v.final}>
            <Star size={13} /> {v.final ? 'Definitief' : 'Als definitief markeren'}
          </button>
          <button type="button" className="btn small" onClick={() => store.setVariantArchitecture(v.id, !v.ownArchitecture)} data-tip={v.ownArchitecture ? 'Weer de gedeelde plattegrond gebruiken (afwerking en inrichting blijven)' : 'Muren, ramen en deuren in deze variant los aanpassen'}>
            {v.ownArchitecture ? <Unlock size={13} /> : <Lock size={13} />} {v.ownArchitecture ? 'Plattegrond delen' : 'Eigen plattegrond'}
          </button>
          <button
            type="button"
            className="btn small danger"
            disabled={project.variants.length <= 1}
            onClick={async () => {
              if (await askConfirm({ title: 'Variant verwijderen', message: `“${v.name}” met al zijn meubels, afwerking, lampen en camera's verwijderen? Dit kun je ongedaan maken met ⌘Z.`, confirmLabel: 'Verwijderen', danger: true })) store.removeVariant(v.id);
            }}
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>
    </article>
  );
}

export function VariantsPage() {
  const variants = useProjectStore((s) => s.project.variants);
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'duplicate' | 'empty'>('duplicate');
  const used = new Set(variants.map((v) => v.name));
  const suggestions = VARIANT_SUGGESTIONS.filter((s) => !used.has(s));
  const create = (n: string) => {
    const nm = n.trim() || suggestions[0] || `Variant ${variants.length + 1}`;
    useProjectStore.getState().createVariant(nm, mode);
    setName('');
    useStatusStore.getState().setMessage(`Variant “${nm}” gemaakt en geopend.`);
  };
  return (
    <div className="pp">
      <PageHeader title="Ontwerpvarianten" subtitle="Meerdere interieurconcepten voor dezelfde woning. Meubels, vloeren, behang, kleuren, raambekleding, verlichting, maatwerk en camera's horen bij de variant; muren, ramen en deuren worden gedeeld (tenzij je een eigen plattegrond kiest).">
        <div className="new-variant">
          <input list="variant-suggestions" value={name} onChange={(e) => setName(e.target.value)} placeholder={suggestions[0] ?? 'Naam van de variant'} aria-label="Naam nieuwe variant" onKeyDown={(e) => e.key === 'Enter' && create(name)} />
          <datalist id="variant-suggestions">
            {suggestions.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <select value={mode} onChange={(e) => setMode(e.target.value as 'duplicate' | 'empty')} aria-label="Nieuwe variant als">
            <option value="duplicate">Kopie van de actieve variant</option>
            <option value="empty">Leeg (alleen de plattegrond)</option>
          </select>
          <button type="button" className="btn primary" onClick={() => create(name)}>
            <Plus size={14} /> Nieuwe variant
          </button>
        </div>
      </PageHeader>
      <div className="variant-grid">
        {variants.map((v) => (
          <VariantCard key={v.id} v={v} />
        ))}
      </div>
      <p className="muted small pp-foot">
        <Layers3 size={12} /> Meubels, maatwerk, lampen of de afwerking van een wand of vloer naar andere varianten kopiëren? Selecteer het in de werkruimte en kies <strong>Naar varianten kopiëren</strong> in het eigenschappenpaneel.
      </p>
    </div>
  );
}
