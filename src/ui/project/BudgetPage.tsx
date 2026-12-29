import { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { computeBudget , posten } from '../../core/planning';
import { createId } from '../../core/ids';
import { BUDGET_CATEGORIES, budgetCategoryLabel, orderStatusLabel, type BudgetCategory, type BudgetItem } from '../../model/planning';
import { variantState } from '../../model/variants';
import { useProjectStore } from '../../store/projectStore';
import { Bars, defaultVariantId, euro, euro0, Kpi, PageHeader, VariantSelect } from './common';

/** Budget per project, ruimte en variant, uit de werkelijke ontwerpgegevens plus eigen posten. */
export function BudgetPage() {
  const project = useProjectStore((s) => s.project);
  const [variantId, setVariantId] = useState(() => defaultVariantId(project));
  const vid = project.variants.some((v) => v.id === variantId) ? variantId : project.activeVariantId;
  const b = useMemo(() => computeBudget(project, vid), [project, vid]);
  const perVariant = useMemo(() => project.variants.map((v) => ({ v, s: computeBudget(project, v.id) })), [project]);
  const areas = variantState(project, vid).elements.filter((e) => e.type === 'area');
  const store = useProjectStore.getState();
  const [openCat, setOpenCat] = useState<BudgetCategory | null>(null);

  const addItem = () =>
    store.upsertBudgetItem({ id: createId('post'), variantId: vid, roomId: null, category: 'montage', description: '', amount: null, priceStatus: 'schatting', paid: false });

  const linesByCat = new Map<BudgetCategory, typeof b.lines>();
  for (const l of b.lines) linesByCat.set(l.category, [...(linesByCat.get(l.category) ?? []), l]);

  return (
    <div className="pp">
      <PageHeader title="Budget" subtitle="Prijzen uit je product- en materialenbibliotheek, hoeveelheden uit de calculators (snijverlies, rollen, verpakkingen) en eigen posten. Bedragen zonder prijs worden apart getoond en tellen niet als € 0.">
        <VariantSelect value={vid} onChange={setVariantId} />
      </PageHeader>

      <div className="budget-settings">
        <label>
          Totaalbudget
          <span className="euro-input">
            €
            <input type="number" min={0} step={100} value={project.budget.total ?? ''} placeholder="niet ingesteld" onChange={(e) => store.setBudget({ total: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) }, 'Totaalbudget')} aria-label="Totaalbudget" />
          </span>
        </label>
        <label>
          Onvoorzien
          <span className="euro-input">
            <input type="number" min={0} max={100} step={1} value={project.budget.contingencyPct} onChange={(e) => store.setBudget({ contingencyPct: Math.min(100, Math.max(0, Number(e.target.value) || 0)) }, 'Onvoorzien')} aria-label="Onvoorzien in procenten" />%
          </span>
        </label>
        <label>
          Extra materiaalverlies
          <span className="euro-input">
            <input type="number" min={0} max={100} step={1} value={project.budget.extraWastePct} onChange={(e) => store.setBudget({ extraWastePct: Math.min(100, Math.max(0, Number(e.target.value) || 0)) }, 'Extra materiaalverlies')} aria-label="Extra materiaalverlies in procenten" />%
          </span>
        </label>
        <p className="muted small">Snijverlies zit al in de calculators (vloer 7 %, tegels 10 %, behang per baan op rapport). Extra verlies komt daar bovenop.</p>
      </div>

      <div className="kpis" data-testid="budget-kpis">
        <Kpi label="Totaalbudget" value={euro0(b.budget)} tone={b.budget === null ? 'muted' : undefined} />
        <Kpi label="Verwachte kosten" value={euro0(b.expectedWithContingency)} note={`${euro0(b.expected)} + ${project.budget.contingencyPct}% onvoorzien`} />
        <Kpi label="Resterend budget" value={euro0(b.remaining)} tone={b.remaining !== null && b.remaining < 0 ? 'warn' : 'ok'} />
        <Kpi label="Al uitgegeven" value={euro0(b.spent)} note="besteld, geleverd of betaald" />
        <Kpi label="Nog te besteden" value={euro0(b.toSpend)} />
        <Kpi label="Zonder prijs" value={String(b.missingPrice.length)} note="niet meegeteld" tone={b.missingPrice.length ? 'warn' : 'ok'} />
      </div>
      <p className="muted small">
        Definitieve prijzen {euro(b.definitive)} · schattingen {euro(b.estimate)} · optioneel (niet meegeteld) {euro(b.optional)} · reeds in bezit {euro(b.owned)}
      </p>

      <div className="budget-charts">
        <div className="chart-card">
          <h3>Kosten per categorie</h3>
          <Bars data={b.byCategory.map((c) => ({ label: budgetCategoryLabel(c.category), value: c.amount, note: c.missing ? `+${c.missing} zonder prijs` : undefined }))} format={euro0} />
        </div>
        <div className="chart-card">
          <h3>Kosten per ruimte</h3>
          <Bars data={b.byRoom.map((r) => ({ label: r.room.name, value: r.amount, note: r.missing ? `+${r.missing} zonder prijs` : undefined }))} format={euro0} />
        </div>
        <div className="chart-card">
          <h3>Kosten per ontwerpvariant</h3>
          <Bars data={perVariant.map(({ v, s }) => ({ label: `${v.name}${v.final ? ' ★' : ''}`, value: s.expectedWithContingency, note: s.missingPrice.length ? `+${s.missingPrice.length} zonder prijs` : undefined }))} format={euro0} />
        </div>
      </div>

      {b.missingPrice.length > 0 && (
        <div className="missing-box" data-testid="missing-prices">
          <h3>Nog geen prijs bekend</h3>
          <ul>
            {b.missingPrice.map((l) => (
              <li key={l.key}>
                {l.description} <span className="muted">· {budgetCategoryLabel(l.category)}</span>
              </li>
            ))}
          </ul>
          <p className="muted small">Vul de prijs in bij het product of materiaal in de bibliotheek (en werk het project bij), of voeg een eigen post toe.</p>
        </div>
      )}

      <h2 className="pp-h2">Alle posten</h2>
      <table className="pp-table budget-table">
        <thead>
          <tr>
            <th>Categorie</th>
            <th className="num">Bedrag</th>
            <th>Posten</th>
          </tr>
        </thead>
        <tbody>
          {BUDGET_CATEGORIES.filter((c) => linesByCat.has(c.id)).map((c) => {
            const ls = linesByCat.get(c.id)!;
            const counted = ls.filter((l) => l.status !== 'inbezit' && l.status !== 'optioneel');
            const sum = counted.reduce((s, l) => s + (l.amount ?? 0), 0);
            const open = openCat === c.id;
            return [
              <tr key={c.id} className="cat-row" onClick={() => setOpenCat(open ? null : c.id)}>
                <td>
                  <button type="button" className="link" aria-expanded={open}>
                    {open ? '▾' : '▸'} {c.label}
                  </button>
                </td>
                <td className="num">{euro(sum)}</td>
                <td className="muted small">
                  {posten(ls.length)}{counted.some((l) => l.amount === null) ? ` · ${counted.filter((l) => l.amount === null).length} zonder prijs` : ''}
                </td>
              </tr>,
              ...(open
                ? ls.map((l) => (
                    <tr key={l.key} className="sub-row">
                      <td>
                        {l.description}
                        <div className="muted small">{l.rooms.map((r) => r.room.name).join(', ')}</div>
                      </td>
                      <td className="num">
                        {l.amount === null ? <span className="warn-text">geen prijs</span> : euro(l.amount)}
                        <div className={`price-tag ${l.priceStatus}`}>{l.priceStatus}</div>
                      </td>
                      <td className="small">{orderStatusLabel(l.status)}{l.source === 'material' ? ' · berekend met de calculator' : ''}</td>
                    </tr>
                  ))
                : []),
            ];
          })}
        </tbody>
        <tfoot>
          <tr>
            <td>Subtotaal</td>
            <td className="num">{euro(b.expected)}</td>
            <td />
          </tr>
          <tr>
            <td>Onvoorzien ({project.budget.contingencyPct}%)</td>
            <td className="num">{euro(b.contingency)}</td>
            <td />
          </tr>
          <tr>
            <td>
              <strong>Verwachte totale kosten</strong>
            </td>
            <td className="num">
              <strong>{euro(b.expectedWithContingency)}</strong>
            </td>
            <td className="muted small">{b.missingPrice.length ? `exclusief ${posten(b.missingPrice.length)} zonder prijs` : 'alle posten hebben een prijs'}</td>
          </tr>
        </tfoot>
      </table>

      <h2 className="pp-h2">
        Eigen posten
        <button type="button" className="btn small" onClick={addItem}>
          <Plus size={13} /> Post toevoegen
        </button>
      </h2>
      <p className="muted small">Montage, bezorgkosten, offertes, kortingen (negatief bedrag) of andere kosten.</p>
      <table className="pp-table manual-table">
        <thead>
          <tr>
            <th>Omschrijving</th>
            <th>Categorie</th>
            <th>Ruimte</th>
            <th>Geldt voor</th>
            <th className="num">Bedrag (€)</th>
            <th>Prijs</th>
            <th>Betaald</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {project.budget.items.map((it) => {
            const up = (p: Partial<BudgetItem>) => store.upsertBudgetItem({ ...it, ...p });
            return (
              <tr key={it.id}>
                <td>
                  <input className="input text" defaultValue={it.description} onBlur={(e) => e.target.value !== it.description && up({ description: e.target.value })} aria-label="Omschrijving post" placeholder="Bijv. montage keuken" />
                </td>
                <td>
                  <select value={it.category} onChange={(e) => up({ category: e.target.value as BudgetCategory })} aria-label="Categorie post">
                    {BUDGET_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>{c.label}</option>
                    ))}
                  </select>
                </td>
                <td>
                  <select value={it.roomId ?? ''} onChange={(e) => up({ roomId: e.target.value || null })} aria-label="Ruimte post">
                    <option value="">Hele woning</option>
                    {areas.map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                </td>
                <td>
                  <select value={it.variantId ?? ''} onChange={(e) => up({ variantId: e.target.value || null })} aria-label="Variant post">
                    <option value="">Alle varianten</option>
                    {project.variants.map((v) => (
                      <option key={v.id} value={v.id}>{v.name}</option>
                    ))}
                  </select>
                </td>
                <td className="num">
                  <input type="number" step={1} defaultValue={it.amount ?? ''} placeholder="onbekend" onBlur={(e) => up({ amount: e.target.value === '' ? null : Number(e.target.value) })} aria-label="Bedrag post" />
                </td>
                <td>
                  <select value={it.priceStatus} onChange={(e) => up({ priceStatus: e.target.value as BudgetItem['priceStatus'] })} aria-label="Prijsstatus post">
                    <option value="schatting">Schatting</option>
                    <option value="definitief">Definitief</option>
                  </select>
                </td>
                <td>
                  <input type="checkbox" checked={it.paid} onChange={(e) => up({ paid: e.target.checked })} aria-label="Betaald" />
                </td>
                <td>
                  <button type="button" className="icon-btn" onClick={() => store.removeBudgetItem(it.id)} aria-label="Post verwijderen">
                    <Trash2 size={13} />
                  </button>
                </td>
              </tr>
            );
          })}
          {project.budget.items.length === 0 && (
            <tr>
              <td colSpan={8} className="muted small">
                Nog geen eigen posten.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
