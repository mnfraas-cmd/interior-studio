import { useMemo, useState } from 'react';
import { ExternalLink, Search } from 'lucide-react';
import { moodboardOnlyProducts, placedProducts, treatments } from '../../core/planning';
import { ORDER_STATUSES, type OrderStatus } from '../../model/planning';
import { categoryLabel, PRODUCT_CATEGORIES } from '../../model/product';
import { useProjectStore } from '../../store/projectStore';
import { AssetImg, defaultVariantId, Empty, euro, PageHeader, VariantSelect } from './common';

/** Alle producten die werkelijk in het ontwerp staan, met prijs, aantal, ruimte en bestelstatus. */
export function ProductsPage() {
  const project = useProjectStore((s) => s.project);
  const [variantId, setVariantId] = useState(() => defaultVariantId(project));
  const vid = project.variants.some((v) => v.id === variantId) ? variantId : project.activeVariantId;
  const [q, setQ] = useState('');
  const [room, setRoom] = useState('');
  const [cat, setCat] = useState('');
  const [shop, setShop] = useState('');
  const [status, setStatus] = useState('');
  const lines = useMemo(() => placedProducts(project, vid), [project, vid]);
  const tlines = useMemo(() => treatments(project, vid), [project, vid]);
  const onlyBoard = useMemo(() => moodboardOnlyProducts(project, vid), [project, vid]);
  const rooms = [...new Map(lines.flatMap((l) => l.rooms).map((r) => [r.id ?? r.name, r])).values()];
  const shops = [...new Set(lines.map((l) => l.shop || 'Leverancier onbekend'))].sort();
  const filtered = lines.filter(
    (l) =>
      (!q || `${l.name} ${l.brand} ${l.sku} ${l.execution}`.toLowerCase().includes(q.toLowerCase())) &&
      (!room || l.rooms.some((r) => (r.id ?? r.name) === room)) &&
      (!cat || l.category === cat) &&
      (!shop || (l.shop || 'Leverancier onbekend') === shop) &&
      (!status || l.order.status === status),
  );
  const total = filtered.reduce((s, l) => s + (l.total ?? 0), 0);
  const missing = filtered.filter((l) => l.total === null).length;
  const update = (key: string, patch: Parameters<ReturnType<typeof useProjectStore.getState>['updateOrder']>[1], label?: string) => useProjectStore.getState().updateOrder(key, patch, label);

  return (
    <div className="pp">
      <PageHeader title="Productoverzicht" subtitle="Automatisch uit het ontwerp: dezelfde uitvoering wordt samengevoegd. Prijzen komen uit je productbibliotheek; onbekende prijzen worden niet als € 0 geteld.">
        <VariantSelect value={vid} onChange={setVariantId} />
      </PageHeader>
      <div className="pp-filters">
        <label className="pp-search">
          <Search size={13} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Zoeken op naam, merk, artikelnummer" aria-label="Producten zoeken" />
        </label>
        <select value={room} onChange={(e) => setRoom(e.target.value)} aria-label="Filter op ruimte">
          <option value="">Alle ruimtes</option>
          {rooms.map((r) => (
            <option key={r.id ?? r.name} value={r.id ?? r.name}>{r.name}</option>
          ))}
        </select>
        <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Filter op categorie">
          <option value="">Alle categorieën</option>
          {PRODUCT_CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>{c.label}</option>
          ))}
        </select>
        <select value={shop} onChange={(e) => setShop(e.target.value)} aria-label="Filter op leverancier">
          <option value="">Alle leveranciers</option>
          {shops.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter op bestelstatus">
          <option value="">Alle statussen</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>
      </div>
      {lines.length === 0 ? (
        <Empty title="Nog geen producten in deze variant">Plaats producten uit je bibliotheek in de werkruimte (Inrichten). Ze verschijnen hier vanzelf, met aantallen per ruimte.</Empty>
      ) : (
        <div className="pp-table-wrap">
          <table className="pp-table products-table" data-testid="products-table">
            <thead>
              <tr>
                <th />
                <th>Product</th>
                <th>Afmetingen</th>
                <th>Uitvoering</th>
                <th className="num">Aantal</th>
                <th>Ruimte</th>
                <th className="num">Per stuk</th>
                <th className="num">Totaal</th>
                <th>Status</th>
                <th>Opmerking</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((l) => (
                <tr key={l.key}>
                  <td className="thumb">
                    <AssetImg id={l.photoAssetId} alt={l.name} />
                  </td>
                  <td>
                    <strong>{l.name}</strong>
                    <div className="muted small">
                      {[l.brand, l.sku && `art. ${l.sku}`, l.category && categoryLabel(l.category)].filter(Boolean).join(' · ')}
                    </div>
                    {l.url && (
                      <a href={l.url} target="_blank" rel="noreferrer" className="small">
                        <ExternalLink size={11} /> {l.shop || 'Webshop'}
                      </a>
                    )}
                  </td>
                  <td className="nowrap">
                    {Math.round(l.dims.width * 100)} × {Math.round(l.dims.depth * 100)} × {Math.round(l.dims.height * 100)} cm
                  </td>
                  <td className="small">{l.execution || <span className="muted">standaard</span>}</td>
                  <td className="num">
                    {l.quantity}
                    {l.quantity !== l.placed && <div className="muted small">{l.placed} geplaatst</div>}
                  </td>
                  <td className="small">{l.perRoom.map((r) => `${r.room.name}${r.count > 1 ? ` (${r.count})` : ''}`).join(', ')}</td>
                  <td className="num">{l.unitPrice === null ? <span className="warn-text">onbekend</span> : euro(l.unitPrice)}</td>
                  <td className="num">
                    {l.total === null ? <span className="warn-text">—</span> : euro(l.total)}
                    {l.total !== null && <div className={`price-tag ${l.order.priceStatus}`}>{l.order.priceStatus}</div>}
                  </td>
                  <td>
                    <select value={l.order.status} onChange={(e) => update(l.key, { status: e.target.value as OrderStatus }, `Status ${l.name}`)} aria-label={`Status ${l.name}`} className={`status-select ${l.order.status}`}>
                      {ORDER_STATUSES.map((s) => (
                        <option key={s.id} value={s.id}>{s.label}</option>
                      ))}
                    </select>
                    <select value={l.order.priceStatus} onChange={(e) => update(l.key, { priceStatus: e.target.value as 'definitief' | 'schatting' }, 'Prijsstatus')} aria-label={`Prijsstatus ${l.name}`} className="mini">
                      <option value="definitief">prijs definitief</option>
                      <option value="schatting">prijs geschat</option>
                    </select>
                  </td>
                  <td>
                    <textarea defaultValue={l.order.notes} onBlur={(e) => e.target.value !== l.order.notes && update(l.key, { notes: e.target.value }, 'Opmerking')} rows={2} aria-label={`Opmerking ${l.name}`} placeholder="—" />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={7}>
                  {filtered.length} regels · {filtered.reduce((s, l) => s + l.quantity, 0)} stuks
                  {missing > 0 && <span className="warn-text"> · {missing} zonder prijs (niet meegeteld)</span>}
                </td>
                <td className="num">
                  <strong>{euro(total)}</strong>
                </td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {tlines.length > 0 && (
        <>
          <h2 className="pp-h2">Raambekleding</h2>
          <table className="pp-table">
            <thead>
              <tr>
                <th>Soort</th>
                <th>Maat (b × h)</th>
                <th>Stof</th>
                <th className="num">Aantal</th>
                <th>Ruimte</th>
                <th className="num">Per stuk</th>
                <th className="num">Totaal</th>
              </tr>
            </thead>
            <tbody>
              {tlines.map((t) => (
                <tr key={t.key}>
                  <td>{t.treatment.name}</td>
                  <td>
                    {Math.round(t.width * 100)} × {Math.round(t.height * 100)} cm
                  </td>
                  <td>{t.material?.name ?? <span className="muted">kleur {t.treatment.color}</span>}</td>
                  <td className="num">{t.quantity}</td>
                  <td className="small">{t.rooms.map((r) => r.name).join(', ')}</td>
                  <td className="num">{euro(t.unitPrice)}</td>
                  <td className="num">
                    {euro(t.total)}
                    {t.priceNote && <div className="muted small">{t.priceNote}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {onlyBoard.length > 0 && (
        <>
          <h2 className="pp-h2">Alleen op een moodboard</h2>
          <p className="muted small">Deze producten staan op een moodboard maar niet in het ontwerp van deze variant. Ze tellen niet mee in het overzicht en het budget.</p>
          <ul className="board-only">
            {onlyBoard.map((p) => (
              <li key={p.id}>
                <AssetImg id={p.photos[0]?.assetId} alt={p.name} />
                <span>{p.name}</span>
                <span className="muted">{euro(p.price)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
