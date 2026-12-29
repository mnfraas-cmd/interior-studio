import { useMemo, useState } from 'react';
import { Download, ExternalLink, FileText, Plus, Search, X } from 'lucide-react';
import { groupBySupplier, moodboardOnlyProducts, shoppingCsv, shoppingList, type ShoppingItem } from '../../core/planning';
import { ORDER_STATUSES, orderStatusLabel, type OrderStatus } from '../../model/planning';
import { safeFileName } from '../../persistence/fileExport';
import { useLibraryStore } from '../../store/libraryStore';
import { useProjectStore } from '../../store/projectStore';
import { AssetImg, defaultVariantId, downloadText, Empty, euro, PageHeader, VariantSelect } from './common';
import { Doc, downloadBlob, SOFT } from './pdfKit';

/** Boodschappenlijst en bestelplanning uit het werkelijke ontwerp. */
export function ShoppingPage() {
  const project = useProjectStore((s) => s.project);
  const library = useLibraryStore((s) => s.products);
  const [variantId, setVariantId] = useState(() => defaultVariantId(project));
  const vid = project.variants.some((v) => v.id === variantId) ? variantId : project.activeVariantId;
  const [bySupplier, setBySupplier] = useState(true);
  const [hideDone, setHideDone] = useState(false);
  const [q, setQ] = useState('');
  const items = useMemo(() => shoppingList(project, vid), [project, vid]);
  const onlyBoard = useMemo(() => moodboardOnlyProducts(project, vid), [project, vid]);
  const shown = items.filter((i) => (!hideDone || !i.order.checked) && (!q || `${i.name} ${i.detail} ${i.supplier}`.toLowerCase().includes(q.toLowerCase())));
  const groups = bySupplier ? groupBySupplier(shown) : [{ supplier: 'Alle producten', items: shown }];
  const variantName = project.variants.find((v) => v.id === vid)?.name ?? '';
  const total = shown.filter((i) => i.order.status !== 'inbezit' && i.order.status !== 'optioneel').reduce((s, i) => s + (i.total ?? 0), 0);
  const done = items.filter((i) => i.order.checked).length;
  const up = (i: ShoppingItem, patch: Parameters<ReturnType<typeof useProjectStore.getState>['updateOrder']>[1], label?: string) => useProjectStore.getState().updateOrder(i.key, patch, label);

  const exportPdf = () => {
    const d = new Doc('a4', 'portrait', `${project.name} · Boodschappenlijst · ${variantName}`);
    d.page('Boodschappenlijst', `${project.name}`);
    d.font('helvetica', 'normal', 9, SOFT);
    d.pdf.text(`Variant: ${variantName} · ${new Date().toLocaleDateString('nl-NL')} · ${items.length} regels`, d.m, d.y);
    d.y += 7;
    for (const g of groupBySupplier(items)) {
      d.ensure(20, 'Boodschappenlijst', project.name);
      d.font('times', 'normal', 13);
      d.pdf.text(g.supplier, d.m, d.y + 4);
      d.y += 8;
      d.table(
        [
          { title: '', width: 7 },
          { title: 'Product', width: 66 },
          { title: 'Ruimte', width: 28 },
          { title: 'Aantal', width: 18, align: 'right' },
          { title: 'Totaal', width: 22, align: 'right' },
          { title: 'Status', width: 25 },
          { title: 'Levering', width: 12 },
        ],
        g.items.map((i) => [i.order.checked ? '[x]' : '[ ]', { text: `${i.name}${i.detail ? `\n${i.detail}` : ''}`, link: i.url || undefined }, i.rooms.join(', '), i.quantity === null ? '?' : `${String(i.quantity).replace('.', ',')} ${i.unit}`, euro(i.total), orderStatusLabel(i.order.status), i.order.deliveryDate ? i.order.deliveryDate.split('-').reverse().slice(0, 2).join('-') : '']),
        { label: 'Boodschappenlijst', title: project.name, size: 8 },
      );
    }
    d.ensure(12);
    d.font('helvetica', 'bold', 10);
    d.pdf.text(`Totaal (zonder optioneel en in bezit): ${euro(items.filter((i) => i.order.status !== 'inbezit' && i.order.status !== 'optioneel').reduce((s, i) => s + (i.total ?? 0), 0))}`, d.m, d.y + 4);
    const missing = items.filter((i) => i.total === null).length;
    if (missing) {
      d.font('helvetica', 'normal', 8.5, SOFT);
      d.pdf.text(`${missing} regel(s) zonder prijs zijn niet meegeteld.`, d.m, d.y + 9);
    }
    downloadBlob(d.finish(), `${safeFileName(project.name)} boodschappenlijst ${safeFileName(variantName)}.pdf`);
  };

  return (
    <div className="pp">
      <PageHeader title="Boodschappenlijst" subtitle="Uit het ontwerp: dubbele producten met dezelfde uitvoering zijn samengevoegd; materialen in rollen, verpakkingen en liters uit de calculators.">
        <VariantSelect value={vid} onChange={setVariantId} />
        <button type="button" className="btn" onClick={() => downloadText(shoppingCsv(items, orderStatusLabel), `${safeFileName(project.name)} boodschappenlijst ${safeFileName(variantName)}.csv`)} disabled={!items.length}>
          <Download size={13} /> CSV
        </button>
        <button type="button" className="btn" onClick={exportPdf} disabled={!items.length}>
          <FileText size={13} /> PDF
        </button>
      </PageHeader>
      <div className="pp-filters">
        <label className="pp-search">
          <Search size={13} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Zoeken" aria-label="Boodschappenlijst doorzoeken" />
        </label>
        <label className="check">
          <input type="checkbox" checked={bySupplier} onChange={(e) => setBySupplier(e.target.checked)} /> Per leverancier
        </label>
        <label className="check">
          <input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} /> Afgevinkte verbergen
        </label>
        <span className="muted small">
          {done} van {items.length} afgevinkt · {euro(total)}
        </span>
      </div>
      {items.length === 0 && <Empty title="De boodschappenlijst is leeg">Plaats producten en breng materialen aan in deze variant; de lijst vult zich vanzelf.</Empty>}
      {groups.map((g) => (
        <section key={g.supplier} className="shop-group">
          <h2 className="pp-h2">
            {g.supplier} <span className="muted small">{g.items.length} regels · {euro(g.items.reduce((s, i) => s + (i.total ?? 0), 0))}</span>
          </h2>
          <ul className="shop-list" data-testid="shopping-list">
            {g.items.map((i) => (
              <li key={i.key} className={i.order.checked ? 'done' : ''}>
                <input type="checkbox" checked={i.order.checked} onChange={(e) => up(i, { checked: e.target.checked }, e.target.checked ? 'Afgevinkt' : 'Niet afgevinkt')} aria-label={`${i.name} afvinken`} />
                <AssetImg id={i.photoAssetId} alt={i.name} className="shop-thumb" />
                <div className="shop-main">
                  <strong>{i.name}</strong>
                  <span className="muted small">{i.detail}</span>
                  <span className="muted small">{i.rooms.join(', ')}</span>
                  {i.order.alternatives.length > 0 && (
                    <span className="alts small">
                      Alternatieven:{' '}
                      {i.order.alternatives.map((id) => {
                        const p = library.find((x) => x.id === id) ?? project.products.find((x) => x.id === id);
                        return (
                          <span key={id} className="alt-chip">
                            {p?.url ? (
                              <a href={p.url} target="_blank" rel="noreferrer">
                                {p.name}
                              </a>
                            ) : (
                              p?.name ?? 'onbekend product'
                            )}
                            {p?.price != null && ` · ${euro(p.price)}`}
                            <button type="button" aria-label="Alternatief verwijderen" onClick={() => up(i, { alternatives: i.order.alternatives.filter((x) => x !== id) }, 'Alternatief verwijderen')}>
                              <X size={10} />
                            </button>
                          </span>
                        );
                      })}
                    </span>
                  )}
                </div>
                <div className="shop-qty">
                  <input type="number" min={0} step={i.kind === 'material' ? 0.1 : 1} value={i.quantity ?? ''} onChange={(e) => up(i, { quantity: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) }, 'Aantal aanpassen')} aria-label={`Aantal ${i.name}`} />
                  <span className="muted small">{i.unit}</span>
                  {i.order.quantity !== null && i.computed !== null && i.order.quantity !== i.computed && <span className="muted small">berekend {String(i.computed).replace('.', ',')}</span>}
                </div>
                <div className="shop-price">
                  {i.total === null ? <span className="warn-text">prijs onbekend</span> : euro(i.total)}
                  {i.unitPrice !== null && <span className="muted small">{euro(i.unitPrice)} / {i.unit}</span>}
                </div>
                <div className="shop-status">
                  <select value={i.order.status} onChange={(e) => up(i, { status: e.target.value as OrderStatus }, 'Bestelstatus')} aria-label={`Bestelstatus ${i.name}`} className={`status-select ${i.order.status}`}>
                    {ORDER_STATUSES.map((s) => (
                      <option key={s.id} value={s.id}>{s.label}</option>
                    ))}
                  </select>
                  <input type="date" value={i.order.deliveryDate} onChange={(e) => up(i, { deliveryDate: e.target.value }, 'Leverdatum')} aria-label={`Leverdatum ${i.name}`} />
                </div>
                <div className="shop-extra">
                  {i.url ? (
                    <a className="btn small" href={i.url} target="_blank" rel="noreferrer">
                      <ExternalLink size={12} /> Openen
                    </a>
                  ) : (
                    <span className="muted small">geen link</span>
                  )}
                  {i.kind === 'product' && (
                    <select value="" onChange={(e) => e.target.value && up(i, { alternatives: [...new Set([...i.order.alternatives, e.target.value])] }, 'Alternatief toevoegen')} aria-label={`Alternatief voor ${i.name}`} className="mini">
                      <option value="">+ alternatief…</option>
                      {library.filter((p) => !i.key.startsWith(`p:${p.id}:`)).map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                  )}
                  <input className="input text" defaultValue={i.order.notes} placeholder="Opmerking" onBlur={(e) => e.target.value !== i.order.notes && up(i, { notes: e.target.value }, 'Opmerking')} aria-label={`Opmerking ${i.name}`} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {onlyBoard.length > 0 && (
        <section className="shop-group">
          <h2 className="pp-h2">
            Alleen op een moodboard <span className="muted small">niet in het ontwerp, niet in de lijst</span>
          </h2>
          <ul className="board-only">
            {onlyBoard.map((p) => (
              <li key={p.id}>
                <AssetImg id={p.photos[0]?.assetId} alt={p.name} />
                <span>{p.name}</span>
                <span className="muted">{euro(p.price)}</span>
                <Plus size={12} className="muted" aria-hidden />
                <span className="muted small">plaats het in de werkruimte om het te bestellen</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
