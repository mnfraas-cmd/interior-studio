import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, ExternalLink, Loader2, Lock, MessageSquare, Search, Send, ShoppingBag, Sparkles, Wand2, X } from 'lucide-react';
import { Dialog } from '../Dialog';
import { useUiStore } from '../../store/uiStore';
import { useProjectStore } from '../../store/projectStore';
import { useLibraryStore } from '../../store/libraryStore';
import { useMaterialStore } from '../../store/materialStore';
import { useStatusStore } from '../../store/projectActions';
import { AiError } from '../../integrations/aiClient';
import { askAssistant, requestDesignProposal, searchProducts, type ChatTurn, type DesignProposal, type ShopperCandidate } from '../../integrations/designerAi';
import { applyActions, checkActions, type ActionCheck, type DesignAction } from '../../core/designActions';
import { fetchExternal } from '../../import/productLink';
import { extractFromHtml, type ProductCandidate } from '../../import/productSources';
import { formatNumber } from '../../core/units';
import { useStudioPrefill } from './ProductStudioDialog';

/**
 * AI-hulp (fase 8.4–8.6): ontwerper, Personal Shopper en assistent. Alles wat de AI voorstelt,
 * wordt eerst gecontroleerd en pas na goedkeuring toegepast (ongedaan te maken met ⌘Z).
 * Een goedgekeurd ontwerpvoorstel wordt een nieuwe variant; het origineel blijft bestaan.
 */

type Tab = 'ontwerper' | 'shopper' | 'assistent';

export function AiHelpDialog() {
  const open = useUiStore((s) => s.dialog === 'ai-help');
  return open ? <Panel /> : null;
}

function useCtx() {
  const products = useLibraryStore((s) => s.products);
  const materials = useMaterialStore((s) => s.materials);
  return useMemo(() => ({ products, materials }), [products, materials]);
}

function errorText(e: unknown): string | null {
  if (e instanceof AiError && e.status === 499) return null;
  return e instanceof Error ? e.message : 'Er ging iets mis.';
}

function Checks({ checks, chosen, setChosen }: { checks: ActionCheck[]; chosen: Set<number>; setChosen: (s: Set<number>) => void }) {
  return (
    <ul className="action-checks" data-testid="action-checks">
      {checks.map((c, i) => (
        <li key={i} className={c.ok ? (c.warnings.length ? 'warn' : 'ok') : 'bad'}>
          <label className="check">
            <input
              type="checkbox"
              disabled={!c.ok}
              checked={c.ok && chosen.has(i)}
              onChange={(e) => {
                const n = new Set(chosen);
                if (e.target.checked) n.add(i);
                else n.delete(i);
                setChosen(n);
              }}
            />{' '}
            {c.ok ? <Check size={12} /> : <X size={12} />} <strong>{c.label}</strong>
          </label>
          {c.action.reason && <span className="muted small"> {c.action.reason}</span>}
          {c.problems.map((p) => (
            <div key={p} className="small bad-text">Niet mogelijk: {p}</div>
          ))}
          {c.warnings.map((p) => (
            <div key={p} className="small warn-text">
              <AlertTriangle size={11} /> {p}
            </div>
          ))}
        </li>
      ))}
    </ul>
  );
}

function Panel() {
  const close = () => useUiStore.getState().setDialog(null);
  const [tab, setTab] = useState<Tab>('ontwerper');
  return (
    <Dialog title="AI-hulp" onClose={close} wide>
      <div className="seg" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'ontwerper'} className={tab === 'ontwerper' ? 'on' : ''} onClick={() => setTab('ontwerper')}>
          <Wand2 size={13} /> Ontwerper
        </button>
        <button type="button" role="tab" aria-selected={tab === 'shopper'} className={tab === 'shopper' ? 'on' : ''} onClick={() => setTab('shopper')}>
          <ShoppingBag size={13} /> Personal Shopper
        </button>
        <button type="button" role="tab" aria-selected={tab === 'assistent'} className={tab === 'assistent' ? 'on' : ''} onClick={() => setTab('assistent')}>
          <MessageSquare size={13} /> Assistent
        </button>
      </div>
      <div className="ai-help-body">
        {tab === 'ontwerper' && <Designer />}
        {tab === 'shopper' && <Shopper />}
        {tab === 'assistent' && <Assistant />}
      </div>
    </Dialog>
  );
}

// ---------------- Ontwerper ----------------

function Designer() {
  const ctx = useCtx();
  const project = useProjectStore((s) => s.project);
  const areas = project.elements.filter((e) => e.type === 'area');
  const locks = project.aiLocks ?? { elementIds: [], surfaceKeys: [] };
  const [brief, setBrief] = useState('');
  const [areaId, setAreaId] = useState<string>('');
  const [favs, setFavs] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [proposal, setProposal] = useState<DesignProposal | null>(null);
  const [checks, setChecks] = useState<ActionCheck[]>([]);
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const abort = useRef<AbortController | null>(null);

  const run = async () => {
    setBusy(true);
    setError('');
    abort.current = new AbortController();
    try {
      const p = await requestDesignProposal(project, brief, { library: ctx.products, materials: ctx.materials, favoritesOnly: favs, areaId: areaId || null }, abort.current.signal);
      const c = checkActions(project, p.actions, ctx);
      setProposal(p);
      setChecks(c);
      setChosen(new Set(c.map((x, i) => (x.ok ? i : -1)).filter((i) => i >= 0)));
    } catch (e) {
      const t = errorText(e);
      if (t) setError(t);
    } finally {
      setBusy(false);
    }
  };

  const approve = () => {
    if (!proposal) return;
    const actions = checks.filter((c, i) => c.ok && chosen.has(i)).map((c) => c.action);
    const store = useProjectStore.getState();
    const sourceName = store.project.variants.find((v) => v.id === store.project.activeVariantId)?.name ?? '';
    store.createVariant(`AI: ${proposal.title}`.slice(0, 60), 'duplicate');
    let result = { applied: 0, skipped: 0 };
    store.commit(`AI-voorstel “${proposal.title}” toepassen`, (draft) => {
      result = applyActions(draft, actions, ctx);
      const v = draft.variants.find((x) => x.id === draft.activeVariantId);
      if (v) v.notes = [`AI-voorstel op basis van “${sourceName}” (${proposal.source}).`, proposal.summary, ...proposal.notes].filter(Boolean).join('\n');
    });
    useStatusStore.getState().setMessage(`Nieuwe variant “AI: ${proposal.title}” met ${result.applied} wijziging(en). “${sourceName}” is ongewijzigd; met ⌘Z maak je het ongedaan.`);
    useUiStore.getState().setDialog(null);
  };

  return (
    <div className="ai-designer">
      <p className="muted small">
        De AI doet een concreet voorstel met producten en materialen uit je bibliotheek. Elk voorstel wordt gecontroleerd op muren, meubels, deuren, ramen en doorlopen. Goedgekeurd wordt het een nieuwe variant; je huidige ontwerp blijft bestaan. Muren, deuren en ramen past de AI nooit aan.
        {locks.elementIds.length + locks.surfaceKeys.length > 0 && (
          <>
            {' '}
            <Lock size={11} /> {locks.elementIds.length} product(en) en {locks.surfaceKeys.length} oppervlak(ken) vergrendeld.
          </>
        )}
      </p>
      <div className="field-row">
        <label>Ruimte</label>
        <select value={areaId} onChange={(e) => setAreaId(e.target.value)} aria-label="Ruimte voor het voorstel">
          <option value="">Hele verdieping</option>
          {areas.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </div>
      <textarea className="input text" rows={3} value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="Bijv.: maak de woonkamer gezelliger met een leeshoek bij het raam, behoud de bank." aria-label="Opdracht voor de AI-ontwerper" data-testid="designer-brief" />
      <label className="check small">
        <input type="checkbox" checked={favs} onChange={(e) => setFavs(e.target.checked)} /> Alleen favoriete producten gebruiken
      </label>
      <div className="mb-row">
        <button type="button" className="btn primary" disabled={busy || !brief.trim()} onClick={() => void run()} data-testid="designer-run">
          {busy ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />} Voorstel maken
        </button>
        {busy && (
          <button type="button" className="btn" onClick={() => abort.current?.abort()}>
            Annuleren
          </button>
        )}
      </div>
      {error && <p className="warn-note small">{error}</p>}
      {proposal && (
        <div className="proposal" data-testid="designer-proposal">
          <h4>{proposal.title}</h4>
          <p>{proposal.summary}</p>
          {proposal.notes.map((n) => (
            <p key={n} className="muted small">• {n}</p>
          ))}
          {proposal.rejected > 0 && <p className="muted small">{proposal.rejected} onleesbare actie(s) genegeerd.</p>}
          <Checks checks={checks} chosen={chosen} setChosen={setChosen} />
          <div className="mb-row">
            <button type="button" className="btn primary" disabled={!chosen.size} onClick={approve} data-testid="designer-approve">
              <Check size={13} /> Goedkeuren als nieuwe variant ({chosen.size})
            </button>
            <span className="muted small">Bron: {proposal.source}</span>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------- Personal Shopper ----------------

interface Verified {
  cand: ShopperCandidate;
  ok: boolean;
  reason?: string;
  page?: ProductCandidate;
  image?: string;
}

function Shopper() {
  const [query, setQuery] = useState('');
  const [wishes, setWishes] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [items, setItems] = useState<Verified[]>([]);
  const [showUnverified, setShowUnverified] = useState(false);
  const [source, setSource] = useState('');

  const run = async () => {
    setError('');
    setItems([]);
    setBusy('Zoeken op internet…');
    try {
      const r = await searchProducts(query, wishes);
      setSource(r.source);
      setBusy(`Controleren: ${r.candidates.length} productpagina('s) ophalen…`);
      // Alleen echte, controleerbare producten: elke link wordt opgehaald en gelezen.
      const verified = await Promise.all(
        r.candidates.map(async (cand): Promise<Verified> => {
          const page = await fetchExternal(cand.url, 'text');
          if (!page.ok || typeof page.body !== 'string') return { cand, ok: false, reason: `pagina niet bereikbaar (${page.reason ?? 'onbekend'})` };
          const c = extractFromHtml(page.body, page.finalUrl ?? cand.url);
          if (!c.fields.name) return { cand, ok: false, reason: 'geen productgegevens op de pagina gevonden' };
          if (!c.fields.price && !c.fields.width) return { cand, ok: false, reason: 'geen prijs of maten op de pagina' };
          let image: string | undefined;
          if (c.images[0]) {
            const img = await fetchExternal(c.images[0], 'blob');
            if (img.ok && img.body instanceof Blob) image = URL.createObjectURL(img.body);
          }
          return { cand, ok: true, page: c, image };
        }),
      );
      setItems(verified);
    } catch (e) {
      const t = errorText(e);
      if (t) setError(t);
    } finally {
      setBusy('');
    }
  };

  const importIt = (url: string) => {
    useStudioPrefill.getState().set(url);
    useUiStore.getState().setDialog('product-studio');
  };

  const ok = items.filter((i) => i.ok);
  const bad = items.filter((i) => !i.ok);
  const cm = (v?: number) => (v ? formatNumber(v * 100, 0) : '?');

  return (
    <div className="ai-shopper">
      <p className="muted small">De AI zoekt op internet; daarna haalt de app elke productpagina zelf op. Je ziet alleen producten waarvan de pagina echt bestaat en naam plus prijs of maten toont. Controleer en importeer ze via de Product Studio.</p>
      <div className="field-row">
        <label>Zoek</label>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Bijv. ronde fauteuil bruin velvet" aria-label="Wat zoek je" data-testid="shopper-query" />
      </div>
      <div className="field-row">
        <label>Wensen</label>
        <input value={wishes} onChange={(e) => setWishes(e.target.value)} placeholder="Bijv. max. 80 cm breed, tot € 700" aria-label="Wensen" />
      </div>
      <button type="button" className="btn primary" disabled={!query.trim() || !!busy} onClick={() => void run()} data-testid="shopper-run">
        {busy ? <Loader2 size={13} className="spin" /> : <Search size={13} />} {busy || 'Zoeken'}
      </button>
      {error && <p className="warn-note small">{error}</p>}
      {items.length > 0 && (
        <>
          <p className="small">{ok.length} gecontroleerd product(en){source ? ` · gezocht met ${source}` : ''}.</p>
          <div className="shop-cards" data-testid="shopper-results">
            {ok.map(({ cand, page, image }) => {
              const f = page!.fields;
              return (
                <div key={cand.url} className="shop-card">
                  {image ? <img src={image} alt="" /> : <div className="wiz-empty" />}
                  <div className="shop-info">
                    <strong>{f.name?.value}</strong>
                    <span className="muted small">{[f.brand?.value, f.shop?.value].filter(Boolean).join(' · ')}</span>
                    <span className="small">
                      {f.width || f.depth || f.height ? `${cm(f.width?.value)} × ${cm(f.depth?.value)} × ${cm(f.height?.value)} cm` : 'maten niet op de pagina'}
                      {f.materials ? ` · ${f.materials.value}` : ''}
                      {f.colors ? ` · ${f.colors.value}` : ''}
                    </span>
                    <span className="small">{f.price ? `€ ${formatNumber(f.price.value, 2)}` : 'prijs niet op de pagina'}</span>
                    {cand.reason && <span className="muted small">{cand.reason}</span>}
                    <div className="mb-row">
                      <button type="button" className="btn small primary" onClick={() => importIt(cand.url)}>
                        Controleren en toevoegen
                      </button>
                      <a className="btn small" href={cand.url} target="_blank" rel="noreferrer noopener">
                        <ExternalLink size={12} /> Winkel
                      </a>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {bad.length > 0 && (
            <>
              <button type="button" className="collapse-toggle" onClick={() => setShowUnverified(!showUnverified)}>
                {bad.length} niet te controleren link(s) {showUnverified ? 'verbergen' : 'tonen'}
              </button>
              {showUnverified && (
                <ul className="small muted" data-testid="shopper-unverified">
                  {bad.map((b) => (
                    <li key={b.cand.url}>
                      {b.cand.name}: {b.reason}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

// ---------------- Assistent ----------------

interface Msg extends ChatTurn {
  actions?: DesignAction[];
  checks?: ActionCheck[];
  applied?: boolean;
  source?: string;
}

function Assistant() {
  const ctx = useCtx();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [includeProject, setIncludeProject] = useState(true);
  const [chosen, setChosen] = useState<Record<number, Set<number>>>({});

  const send = async () => {
    const q = text.trim();
    if (!q) return;
    const history: Msg[] = [...msgs, { role: 'user', text: q }];
    setMsgs(history);
    setText('');
    setBusy(true);
    setError('');
    try {
      const project = useProjectStore.getState().project;
      const r = await askAssistant(project, history, { library: ctx.products, materials: ctx.materials, includeProject });
      const checks = r.actions.length ? checkActions(project, r.actions, ctx) : [];
      const idx = history.length;
      setChosen((c) => ({ ...c, [idx]: new Set(checks.map((x, i) => (x.ok ? i : -1)).filter((i) => i >= 0)) }));
      setMsgs([...history, { role: 'assistant', text: r.answer, actions: r.actions, checks, source: r.source }]);
    } catch (e) {
      const t = errorText(e);
      if (t) setError(t);
    } finally {
      setBusy(false);
    }
  };

  const apply = (i: number) => {
    const m = msgs[i];
    const set = chosen[i] ?? new Set();
    const actions = (m.checks ?? []).filter((c, k) => c.ok && set.has(k)).map((c) => c.action);
    let res = { applied: 0, skipped: 0 };
    useProjectStore.getState().commit('Wijziging van de AI-assistent', (draft) => {
      res = applyActions(draft, actions, ctx);
    });
    setMsgs(msgs.map((x, k) => (k === i ? { ...x, applied: true } : x)));
    useStatusStore.getState().setMessage(`${res.applied} wijziging(en) toegepast. Met ⌘Z maak je het ongedaan.`);
  };

  return (
    <div className="ai-assistant">
      <div className="chat-log" data-testid="assistant-log">
        {msgs.length === 0 && <p className="muted small">Stel een vraag over je ontwerp, bijvoorbeeld “Welke wandkleur past bij mijn vloer?” of “Zet de fauteuil bij het raam”. Wijzigingen voert de assistent pas uit na jouw goedkeuring.</p>}
        {msgs.map((m, i) => (
          <div key={i} className={`chat-msg ${m.role}`}>
            <p>{m.text}</p>
            {m.checks && m.checks.length > 0 && (
              <>
                <Checks checks={m.checks} chosen={chosen[i] ?? new Set()} setChosen={(s) => setChosen({ ...chosen, [i]: s })} />
                <button type="button" className="btn small primary" disabled={m.applied || !(chosen[i]?.size)} onClick={() => apply(i)}>
                  {m.applied ? 'Toegepast' : 'Toepassen in deze variant'}
                </button>
              </>
            )}
            {m.source && <span className="muted small">{m.source}</span>}
          </div>
        ))}
        {busy && (
          <p className="muted small">
            <Loader2 size={12} className="spin" /> Denkt na…
          </p>
        )}
      </div>
      {error && <p className="warn-note small">{error}</p>}
      <label className="check small">
        <input type="checkbox" checked={includeProject} onChange={(e) => setIncludeProject(e.target.checked)} /> Projectgegevens meesturen (nodig voor vragen over je ontwerp)
      </label>
      <div className="chat-input">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !busy && void send()}
          placeholder="Typ je vraag…"
          aria-label="Vraag aan de assistent"
          data-testid="assistant-input"
        />
        <button type="button" className="btn primary" disabled={busy || !text.trim()} onClick={() => void send()} aria-label="Versturen">
          <Send size={13} />
        </button>
      </div>
    </div>
  );
}
