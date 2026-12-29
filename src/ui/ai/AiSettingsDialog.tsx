import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ExternalLink, KeyRound, Loader2, RefreshCw, ShieldCheck, Trash2, XCircle } from 'lucide-react';
import { Dialog } from '../Dialog';
import { useUiStore } from '../../store/uiStore';
import { AI_PROVIDERS, aiDeleteKey, aiModels, aiPrice, aiSchema, aiSetKey, aiStatus, aiTest, aiUsage, type AiProvider, type KeyStatus, type UsageEntry } from '../../integrations/aiClient';
import { useAiSettings } from '../../integrations/aiSettings';
import { recipeById, recipesFor, type Recipe } from '../../integrations/recipes';

type Tab = 'diensten' | 'modellen' | 'privacy' | 'gebruik';

/** Centraal instellingenpaneel voor alle AI-koppelingen. */
export function AiSettingsDialog() {
  const open = useUiStore((s) => s.dialog === 'ai');
  if (!open) return null;
  return <Panel />;
}

function Panel() {
  const [tab, setTab] = useState<Tab>('diensten');
  const [status, setStatus] = useState<KeyStatus | null>(null);
  const [error, setError] = useState('');
  const close = () => useUiStore.getState().setDialog(null);
  const refresh = () =>
    aiStatus()
      .then((s) => {
        setStatus(s);
        setError('');
      })
      .catch((e: Error) => setError(e.message));
  useEffect(() => {
    void refresh();
  }, []);
  return (
    <Dialog title="AI-instellingen" onClose={close} wide>
      <nav className="tabs">
        {(
          [
            ['diensten', 'Diensten en sleutels'],
            ['modellen', 'Modellen en kwaliteit'],
            ['privacy', 'Privacy en weergave'],
            ['gebruik', 'Gebruik en kosten'],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} type="button" aria-selected={tab === id} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>
      <div className="ai-settings">
        {error && <div className="dialog-error">{error}</div>}
        <p className="muted small">
          Alle bestaande functies werken zonder AI. Een AI-dienst gebruik je met je eigen account en API-sleutel; betaalde opdrachten gaan alleen na jouw toestemming. Sleutels worden {status?.storage === 'cloud' ? 'versleuteld bewaard op je eigen server (nooit in de browser)' : status?.storage === 'keychain' ? 'bewaard in de macOS-sleutelhanger' : 'bewaard in een beveiligd bestand op deze computer (alleen leesbaar voor jou)'}, nooit in projecten of exports.
        </p>
        {tab === 'diensten' && status && <Providers status={status} onChange={setStatus} />}
        {tab === 'modellen' && status && <Models status={status} />}
        {tab === 'privacy' && <Privacy />}
        {tab === 'gebruik' && <Usage />}
      </div>
    </Dialog>
  );
}

function Providers({ status, onChange }: { status: KeyStatus; onChange: (s: KeyStatus) => void }) {
  return (
    <div className="ai-providers">
      {AI_PROVIDERS.map((p) => (
        <ProviderRow key={p.id} id={p.id} status={status} onChange={onChange} />
      ))}
    </div>
  );
}

function ProviderRow({ id, status, onChange }: { id: AiProvider; status: KeyStatus; onChange: (s: KeyStatus) => void }) {
  const info = AI_PROVIDERS.find((p) => p.id === id)!;
  const st = status.providers[id];
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async () => {
    setBusy('Opslaan…');
    try {
      const r = await aiSetKey(id, key.trim());
      onChange(r.status);
      setKey('');
      setResult({ ok: true, text: `Opgeslagen (${r.storage === 'cloud' ? 'versleuteld op de server' : r.storage === 'keychain' ? 'sleutelhanger' : 'beveiligd bestand'}).` });
    } catch (e) {
      setResult({ ok: false, text: (e as Error).message });
    }
    setBusy('');
  };
  const test = async () => {
    setBusy('Testen…');
    try {
      const r = await aiTest(id);
      setResult({ ok: true, text: `Verbonden: ${r.detail} (${r.ms} ms). Deze test kost niets.` });
    } catch (e) {
      setResult({ ok: false, text: (e as Error).message });
    }
    setBusy('');
  };
  const remove = async () => {
    const r = await aiDeleteKey(id);
    onChange(r.status);
    setResult(null);
  };
  return (
    <section className="ai-provider" data-testid={`provider-${id}`}>
      <div className="ai-provider-head">
        <strong>{info.label}</strong>
        <span className="muted small">{info.use}</span>
        <span className="spacer" />
        {st.configured ? <span className="badge on">sleutel {st.hint}{st.source === 'env' ? ' (omgevingsvariabele)' : ''}</span> : <span className="badge">geen sleutel</span>}
      </div>
      <div className="ai-provider-row">
        <input type="password" className="input text" placeholder={st.configured ? 'Nieuwe sleutel om te vervangen' : 'Plak hier je API-sleutel'} value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} aria-label={`API-sleutel ${info.label}`} />
        <button type="button" className="btn" onClick={() => void save()} disabled={!key.trim() || !!busy}>
          <KeyRound size={13} /> Opslaan
        </button>
        <button type="button" className="btn" onClick={() => void test()} disabled={!st.configured || !!busy}>
          {busy === 'Testen…' ? <Loader2 size={13} className="spin" /> : <ShieldCheck size={13} />} Verbinding testen
        </button>
        {st.configured && st.source !== 'env' && (
          <button type="button" className="icon-btn" onClick={() => void remove()} aria-label={`Sleutel ${info.label} verwijderen`} data-tip="Sleutel verwijderen">
            <Trash2 size={14} />
          </button>
        )}
        <a className="btn small" href={info.keyUrl} target="_blank" rel="noreferrer">
          <ExternalLink size={12} /> Sleutel aanmaken
        </a>
      </div>
      {result && (
        <p className={`small ${result.ok ? 'ok-text' : 'warn-text'}`}>
          {result.ok ? <CheckCircle2 size={12} /> : <XCircle size={12} />} {result.text}
        </p>
      )}
    </section>
  );
}

function Models({ status }: { status: KeyStatus }) {
  const s = useAiSettings();
  const llmProviders = AI_PROVIDERS.filter((p) => p.kind === 'llm' && status.providers[p.id].configured);
  const [models, setModels] = useState<{ id: string; label: string }[]>([]);
  const [filter, setFilter] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    if (!s.llm.provider || !status.providers[s.llm.provider].configured) return;
    setMsg('Modellen ophalen…');
    aiModels(s.llm.provider)
      .then((m) => {
        setModels(m);
        setMsg('');
      })
      .catch((e: Error) => setMsg(e.message));
  }, [s.llm.provider, status]);
  const shown = models.filter((m) => !filter || m.id.toLowerCase().includes(filter.toLowerCase()) || m.label.toLowerCase().includes(filter.toLowerCase()));
  return (
    <div className="ai-models">
      <h3>Assistent, productherkenning en productzoeken</h3>
      {!llmProviders.length && <p className="warn-note">Sla eerst een sleutel op voor OpenAI of Anthropic.</p>}
      <div className="field-row">
        <label>Dienst</label>
        <select value={s.llm.provider ?? ''} onChange={(e) => s.set({ llm: { provider: (e.target.value || null) as 'openai' | 'anthropic' | null, model: '' } })} aria-label="Dienst voor de assistent">
          <option value="">Geen (AI-assistent uit)</option>
          {llmProviders.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </div>
      {s.llm.provider && (
        <div className="field-row">
          <label>Model</label>
          <div className="ai-model-pick">
            <input className="input text" placeholder="Zoeken in de modellen van je account" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Model zoeken" />
            <select value={s.llm.model} onChange={(e) => s.set({ llm: { ...s.llm, model: e.target.value } })} aria-label="Model voor de assistent" size={6}>
              {shown.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                  {m.label !== m.id ? ` (${m.id})` : ''}
                </option>
              ))}
            </select>
            <p className="muted small">{msg || `Live opgehaald bij ${AI_PROVIDERS.find((p) => p.id === s.llm.provider)!.label}. Kies een model dat afbeeldingen begrijpt (voor foto's en screenshots) en webzoeken ondersteunt (voor productzoeken).`}</p>
          </div>
        </div>
      )}
      <RecipePick task="image-to-3d" title="Foto naar 3D-model" status={status} />
      <RecipePick task="visualise" title="Fotorealistische visualisatie" status={status} />
      <h3>Kwaliteit</h3>
      <div className="seg">
        {(['snel', 'normaal', 'hoog'] as const).map((q) => (
          <button key={q} type="button" className={s.quality === q ? 'on' : ''} onClick={() => s.set({ quality: q })}>
            {q === 'snel' ? 'Snel' : q === 'normaal' ? 'Normaal' : 'Hoog'}
          </button>
        ))}
      </div>
      <p className="muted small">Bepaalt de textuurresolutie van 3D-modellen en de beeldgrootte die naar de dienst gaat. Hoger is mooier, maar langzamer en soms duurder.</p>
    </div>
  );
}

function RecipePick({ task, title, status }: { task: Recipe['task']; title: string; status: KeyStatus }) {
  const s = useAiSettings();
  const value = task === 'image-to-3d' ? s.imageTo3d.recipeId : s.visualise.recipeId;
  const setValue = (id: string | null) => s.set(task === 'image-to-3d' ? { imageTo3d: { recipeId: id } } : { visualise: { recipeId: id } });
  const list = recipesFor(task);
  const r = recipeById(value);
  const [check, setCheck] = useState('');
  const verify = async () => {
    if (!r) return;
    setCheck('Schema en prijs opvragen…');
    try {
      const [schema, price] = await Promise.all([aiSchema(r.provider, r.model), aiPrice(r.provider, r.model).catch(() => null)]);
      const props = Object.keys(schema.input.properties ?? {});
      const missing = r.required.filter((k) => !k.split('|').some((alt) => props.includes(alt)));
      setCheck(
        missing.length
          ? `Let op: het model kent het veld “${missing.join(', ')}” niet meer. Kies een ander model of pas de toewijzing aan (geavanceerd).`
          : `In orde: het actuele schema bevat alle benodigde velden.${price?.amount != null ? ` Prijs volgens ${price.source}: ${price.currency} ${price.amount} per ${price.unit}.` : ' Deze dienst geeft geen prijs via de API; zie de modelpagina.'}`,
      );
    } catch (e) {
      setCheck((e as Error).message);
    }
  };
  return (
    <>
      <h3>{title}</h3>
      <div className="ai-recipes" role="radiogroup" aria-label={title}>
        <label className="check">
          <input type="radio" checked={!value} onChange={() => setValue(null)} /> Niet gebruiken
        </label>
        {list.map((x) => {
          const ok = status.providers[x.provider].configured;
          return (
            <label key={x.id} className={`check${ok ? '' : ' disabled'}`}>
              <input type="radio" checked={value === x.id} onChange={() => setValue(x.id)} disabled={!ok} />
              <span>
                <strong>{x.label}</strong> <span className="muted small">{x.note}</span>
                {!ok && <span className="muted small"> (sleutel ontbreekt)</span>}
              </span>
            </label>
          );
        })}
      </div>
      {r && (
        <div className="ai-recipe-check">
          <button type="button" className="btn small" onClick={() => void verify()}>
            <RefreshCw size={12} /> Model controleren (gratis)
          </button>
          <a className="btn small" href={r.provider === 'fal' ? `https://fal.ai/models/${r.model}` : `https://replicate.com/${r.model}`} target="_blank" rel="noreferrer">
            <ExternalLink size={12} /> Modelpagina
          </a>
          {check && <p className="small">{check}</p>}
          {s.advanced && <Override recipe={r} />}
        </div>
      )}
    </>
  );
}

function Override({ recipe }: { recipe: Recipe }) {
  const s = useAiSettings();
  const [text, setText] = useState(s.overrides[recipe.id] ?? '');
  const valid = useMemo(() => {
    if (!text.trim()) return true;
    try {
      return typeof JSON.parse(text) === 'object';
    } catch {
      return false;
    }
  }, [text]);
  return (
    <div className="field-row">
      <label>Extra invoer (JSON)</label>
      <textarea className={`ai-json${valid ? '' : ' invalid'}`} rows={3} value={text} placeholder='{"veldnaam": "waarde"}' onChange={(e) => setText(e.target.value)} onBlur={() => valid && s.set({ overrides: { ...s.overrides, [recipe.id]: text } })} aria-label="Extra invoer" />
    </div>
  );
}

function Privacy() {
  const s = useAiSettings();
  return (
    <div className="ai-privacy">
      <h3>Toestemming per dienst</h3>
      {AI_PROVIDERS.map((p) => (
        <div key={p.id} className="field-row">
          <label>{p.label}</label>
          <select value={s.consent[p.id]} onChange={(e) => s.set({ consent: { ...s.consent, [p.id]: e.target.value as 'ask' | 'always' } })} aria-label={`Toestemming ${p.label}`}>
            <option value="ask">Elke keer vragen wat er wordt verstuurd</option>
            <option value="always">Niet meer vragen</option>
          </select>
        </div>
      ))}
      <h3>Wat er mee mag</h3>
      <label className="check">
        <input type="checkbox" checked={s.privacy.sendProjectSummary} onChange={(e) => s.set({ privacy: { ...s.privacy, sendProjectSummary: e.target.checked } })} /> De assistent mag een samenvatting van het ontwerp meesturen (ruimtes en maten, meubels, materialen; geen persoonsgegevens)
      </label>
      <div className="field-row">
        <label>Foto's verkleinen tot</label>
        <select value={s.privacy.maxImageSide} onChange={(e) => s.set({ privacy: { ...s.privacy, maxImageSide: Number(e.target.value) } })} aria-label="Maximale fotogrootte">
          {[768, 1024, 1536, 2048].map((n) => (
            <option key={n} value={n}>
              {n} px
            </option>
          ))}
        </select>
      </div>
      <h3>Weergave</h3>
      <label className="check">
        <input type="checkbox" checked={s.showBudget} onChange={(e) => s.set({ showBudget: e.target.checked })} /> Budget tonen in het onderdeel Project (je gegevens blijven altijd bewaard)
      </label>
      <label className="check">
        <input type="checkbox" checked={s.advanced} onChange={(e) => s.set({ advanced: e.target.checked })} /> Geavanceerde modus (technische instellingen, eigen tarieven, invoertoewijzing)
      </label>
    </div>
  );
}

function Usage() {
  const s = useAiSettings();
  const [entries, setEntries] = useState<UsageEntry[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    aiUsage().then(setEntries).catch((e: Error) => setError(e.message));
  }, []);
  const totals = useMemo(() => {
    const t: Record<string, { calls: number; inTok: number; outTok: number; jobs: number; failed: number }> = {};
    for (const e of entries ?? []) {
      const k = `${e.provider}${e.model ? ` · ${e.model}` : ''}`;
      t[k] ??= { calls: 0, inTok: 0, outTok: 0, jobs: 0, failed: 0 };
      if (e.kind === 'llm') {
        t[k].calls += 1;
        t[k].inTok += e.inputTokens ?? 0;
        t[k].outTok += e.outputTokens ?? 0;
      } else if (e.status === 'ok') t[k].jobs += 1;
      if (e.status === 'fout' || e.status === 'failed') t[k].failed += 1;
    }
    return t;
  }, [entries]);
  return (
    <div className="ai-usage">
      {error && <div className="dialog-error">{error}</div>}
      <p className="muted small">Deze registratie staat alleen op je eigen computer. De werkelijke kosten zie je in het dashboard van de dienst. Voor taalmodellen kun je in de geavanceerde modus eigen tarieven per miljoen tokens invullen; er worden geen tarieven bedacht.</p>
      <table className="pp-table">
        <thead>
          <tr>
            <th>Dienst en model</th>
            <th className="num">Vragen</th>
            <th className="num">Tokens in / uit</th>
            <th className="num">Opdrachten</th>
            <th className="num">Mislukt</th>
            <th className="num">Geschatte kosten</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(totals).map(([k, v]) => {
            const model = k.split(' · ')[1] ?? '';
            const rate = s.rates[model];
            return (
              <tr key={k}>
                <td>{k}</td>
                <td className="num">{v.calls}</td>
                <td className="num">
                  {v.inTok.toLocaleString('nl-NL')} / {v.outTok.toLocaleString('nl-NL')}
                </td>
                <td className="num">{v.jobs}</td>
                <td className="num">{v.failed}</td>
                <td className="num">{rate ? `${rate.currency} ${((v.inTok * rate.input + v.outTok * rate.output) / 1e6).toFixed(2)}` : '—'}</td>
              </tr>
            );
          })}
          {!Object.keys(totals).length && (
            <tr>
              <td colSpan={6} className="muted">
                Nog geen AI-opdrachten.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {s.advanced && <Rates models={[...new Set((entries ?? []).filter((e) => e.kind === 'llm' && e.model).map((e) => e.model!))]} />}
    </div>
  );
}

function Rates({ models }: { models: string[] }) {
  const s = useAiSettings();
  if (!models.length) return null;
  return (
    <>
      <h3>Eigen tarieven (per miljoen tokens)</h3>
      {models.map((m) => {
        const r = s.rates[m] ?? { input: 0, output: 0, currency: 'USD' };
        const up = (patch: Partial<typeof r>) => s.set({ rates: { ...s.rates, [m]: { ...r, ...patch } } });
        return (
          <div key={m} className="field-row">
            <label className="mono small">{m}</label>
            <div className="ai-rate">
              <input type="number" min={0} step={0.01} value={r.input} onChange={(e) => up({ input: Number(e.target.value) })} aria-label={`Tarief invoer ${m}`} /> in
              <input type="number" min={0} step={0.01} value={r.output} onChange={(e) => up({ output: Number(e.target.value) })} aria-label={`Tarief uitvoer ${m}`} /> uit
              <select value={r.currency} onChange={(e) => up({ currency: e.target.value })} aria-label="Valuta">
                <option>USD</option>
                <option>EUR</option>
              </select>
            </div>
          </div>
        );
      })}
    </>
  );
}
