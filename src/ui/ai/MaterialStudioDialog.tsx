import { useEffect, useMemo, useState } from 'react';
import { Check, Globe, Grid2x2, ImagePlus, Layers, Loader2, Sparkles, Wallpaper } from 'lucide-react';
import { Dialog } from '../Dialog';
import { useUiStore } from '../../store/uiStore';
import { storeMaterialFile, useMaterialStore } from '../../store/materialStore';
import { useStatusStore } from '../../store/projectActions';
import { createId } from '../../core/ids';
import { autoCrop, crop, makeSeamless, resize } from '../../core/floorProcess';
import { averageColor, correctLighting, detailScore } from '../../core/materialMaps';
import { seamScore, type Pixels } from '../../core/textureProcess';
import { formatNumber } from '../../core/units';
import {
  DEFAULT_EDITS,
  FABRIC_CATEGORIES,
  GLOSS_LABELS,
  MATERIAL_CATEGORIES,
  PLANK_CATEGORIES,
  TILE_CATEGORIES,
  type Gloss,
  type Material,
  type MaterialCategory,
  type PbrMaps,
} from '../../model/materials';
import { newMaterial } from '../../model/validateMaterial';
import { fetchMaterialLink, type MaterialLinkResult } from '../../import/materialLink';
import { recognizeMaterial, type MaterialRecognition } from '../../integrations/materialAi';
import { AiError } from '../../integrations/aiClient';
import { assetPixels, canvasToBlob, IMAGE_ACCEPT, isImageFile, pixelsToCanvas } from '../material/imageUtils';
import { MaterialPreview } from '../material/MaterialSwatch';
import { generateEstimatedMaps } from '../material/pbrGenerate';
import { getAssetUrl } from '../../persistence/assetCache';

/**
 * Material Studio (fase 8.2). Eén ingang voor alle materialen:
 * - vloeren (PVC, laminaat, parket, massief hout, tegels, natuursteen) → de vloerwizard;
 * - behang → de behangwizard (met webshoplink);
 * - alle andere materialen (stoffen, leer, beton, stuc, steen, metaal, vloerkleden, verf…) → hier.
 *
 * Stappen: bron (foto of link, optioneel AI-herkenning) → soort en werkelijke maat →
 * verwerken (lokaal: bijsnijden, lichtcorrectie, naadloos, geschatte technische kaarten) →
 * controleren en opslaan. De originele foto wordt altijd bewaard. Wat geschat is, staat erbij.
 */

const OTHER_CATEGORIES = MATERIAL_CATEGORIES.map((c) => c.id).filter((c) => !PLANK_CATEGORIES.includes(c) && !TILE_CATEGORIES.includes(c) && c !== 'wallpaper' && c !== 'mural');
const STEPS = ['Bron', 'Soort en maat', 'Verwerken', 'Controleren'];

const cmVal = (v: string) => {
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n / 100 : 0;
};

function PxImg({ p, label, testId }: { p: Pixels | null; label: string; testId?: string }) {
  const url = useMemo(() => (p ? pixelsToCanvas(p.width > 600 ? resize(p, 600, Math.max(1, Math.round((600 * p.height) / p.width))) : p).toDataURL('image/jpeg', 0.85) : null), [p]);
  return (
    <figure className="wiz-img" data-testid={testId}>
      {url ? <img src={url} alt={label} /> : <div className="wiz-empty" />}
      <figcaption>{label}</figcaption>
    </figure>
  );
}

function AssetImg({ id, label }: { id: string; label: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    void getAssetUrl(id).then(setUrl);
  }, [id]);
  return (
    <figure>
      {url ? <img src={url} alt={label} /> : <div className="wiz-empty" />}
      <figcaption>{label}</figcaption>
    </figure>
  );
}

export function MaterialStudioDialog() {
  const open = useUiStore((s) => s.dialog === 'material-studio');
  return open ? <Studio /> : null;
}

function Studio() {
  const close = () => useUiStore.getState().setDialog(null);
  const [kind, setKind] = useState<'choose' | 'other'>('choose');
  const [step, setStep] = useState(0);
  const [file, setFile] = useState<{ assetId: string; name: string; mimeType: string; bytes: number; blob: Blob } | null>(null);
  const [source, setSource] = useState<Pixels | null>(null);
  const [link, setLink] = useState('');
  const [fetched, setFetched] = useState<MaterialLinkResult | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [acceptFlat, setAcceptFlat] = useState(false);
  const [ai, setAi] = useState<MaterialRecognition | null>(null);
  const [aiApplied, setAiApplied] = useState(false);

  const [category, setCategory] = useState<MaterialCategory>('upholstery');
  const [name, setName] = useState('');
  const [width, setWidth] = useState('');
  const [color, setColor] = useState('');
  const [gloss, setGloss] = useState<Gloss | ''>('');

  const [trim, setTrim] = useState(true);
  const [lightFix, setLightFix] = useState(true);
  const [seamless, setSeamless] = useState(true);
  const [maps, setMaps] = useState(true);
  const [processed, setProcessed] = useState<Pixels | null>(null);
  const [stored, setStored] = useState<{ assetId: string; mimeType: string; bytes: number } | null>(null);
  const [pbr, setPbr] = useState<PbrMaps>({});

  const W = cmVal(width);

  const choose = async (f: Blob | undefined, label: string) => {
    if (!f) return;
    if (f instanceof File && !isImageFile(f)) return setError('Kies een PNG-, JPEG- of WebP-afbeelding.');
    setError('');
    const s = await storeMaterialFile(f, label);
    setFile({ assetId: s.assetId, name: label, mimeType: s.mimeType, bytes: s.bytes, blob: f });
    setSource(await assetPixels(s.assetId, 2048));
    setAi(null);
    setAiApplied(false);
    if (!name) setName(label.replace(/\.[a-z0-9]+$/i, ''));
  };

  const fetchLink = async () => {
    setBusy('Pagina ophalen…');
    setError('');
    try {
      const r = await fetchMaterialLink(link.trim());
      setFetched(r);
      if (r.name?.value) setName(r.name.value);
      if (r.images[0]) await choose(r.images[0].blob, 'afbeelding 1 van de pagina');
    } finally {
      setBusy('');
    }
  };

  const runAi = async () => {
    if (!file) return;
    setBusy('Materiaal herkennen…');
    setError('');
    try {
      setAi(await recognizeMaterial(file.blob));
    } catch (e) {
      if (!(e instanceof AiError && e.status === 499)) setError(e instanceof Error ? e.message : 'Herkennen mislukt.');
    } finally {
      setBusy('');
    }
  };

  const applyAi = () => {
    if (!ai) return;
    if (ai.category && OTHER_CATEGORIES.includes(ai.category)) setCategory(ai.category);
    if (ai.name && !fetched?.name) setName(ai.name);
    if (ai.color) setColor(ai.color);
    if (ai.gloss) setGloss(ai.gloss);
    if (ai.readableWidth) setWidth(String(Math.round(ai.readableWidth.value * 1000) / 10).replace('.', ','));
    setAiApplied(true);
  };

  // Verwerken (stap 3): lokaal, met de opties van de gebruiker.
  useEffect(() => {
    if (kind !== 'other' || step !== 2 || !source) return;
    let cancelled = false;
    setProcessed(null);
    const t = window.setTimeout(() => {
      let p = source;
      if (trim) {
        const c = autoCrop(p);
        if (c.x0 > 0 || c.y0 > 0 || c.x1 < p.width || c.y1 < p.height) p = crop(p, c);
      }
      if (p.width > 2048) p = resize(p, 2048, Math.round((2048 * p.height) / p.width));
      if (lightFix) p = correctLighting(p, 0.9);
      if (seamless) p = makeSeamless(p);
      if (!cancelled) setProcessed(p);
    }, 30);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [kind, step, source, trim, lightFix, seamless]);

  // Opslaan van de textuur en (optioneel) het schatten van de kaarten.
  useEffect(() => {
    setStored(null);
    setPbr({});
    if (!processed) return;
    let cancelled = false;
    void (async () => {
      const s = await storeMaterialFile(await canvasToBlob(pixelsToCanvas(processed)), `${name || 'materiaal'} textuur`);
      if (cancelled) return;
      setStored(s);
      if (maps) {
        const base = newMaterial(category).surface;
        const m = await generateEstimatedMaps(processed, { relief: base.relief, name: name || 'materiaal' });
        if (!cancelled) setPbr(m);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [processed, maps]);

  const seams = processed ? seamScore(processed) : null;
  const detail = source ? detailScore(source) : null;
  const tooFlat = detail !== null && detail < 0.012;
  const pxPerCm = processed && W ? processed.width / (W * 100) : null;

  const draft = useMemo<Material | null>(() => {
    if (!file || !processed || !stored || !W) return null;
    const m = newMaterial(category, name.trim() || 'Materiaal');
    m.id = `mat-studio-${stored.assetId}`;
    m.color = color || averageColor(processed);
    m.images = [{ assetId: file.assetId, role: 'swatch', name: file.name, mimeType: file.mimeType, bytes: file.bytes }];
    m.texture = { assetId: stored.assetId, sourceAssetId: file.assetId, width: W, height: (W * processed.height) / processed.width, edits: DEFAULT_EDITS, pixelWidth: processed.width, pixelHeight: processed.height };
    m.pbr = maps ? pbr : {};
    if (gloss) m.surface = { ...m.surface, gloss, propertySource: aiApplied && ai?.gloss === gloss ? 'geschat' : 'eigen' };
    if (fetched) {
      m.url = fetched.url;
      m.brand = fetched.brand?.value ?? '';
      m.sku = fetched.sku?.value ?? '';
      m.shop = fetched.shop?.value ?? '';
      if (fetched.price?.value != null) m.price = fetched.price.value;
      if (fetched.specs.packageSize) m.packageSize = fetched.specs.packageSize.value;
    }
    m.notes = [
      'Gemaakt met de Material Studio. De originele foto staat bij de afbeeldingen.',
      `Werkelijke breedte van het getoonde stuk: ${formatNumber(W * 100, 1)} cm (door jou opgegeven${aiApplied && ai?.readableWidth ? `, leesbaar op de foto: “${ai.readableWidth.evidence}”` : ''}).`,
      lightFix ? 'Belichting gelijkgetrokken.' : '',
      seamless ? 'Randen naadloos gemaakt door overvloeien; het motief is niet vervangen.' : '',
      maps && pbr.normal ? 'Normal-, ruwheids-, hoogte- en AO-kaarten zijn lokaal geschat uit de foto (geen fabrikantgegevens).' : '',
      aiApplied && ai ? `AI-schatting (${ai.source}): soort en oppervlak voorgesteld en door jou bevestigd.` : '',
    ]
      .filter(Boolean)
      .join('\n');
    return m;
  }, [file, processed, stored, W, category, name, color, gloss, maps, pbr, fetched, aiApplied, ai, lightFix, seamless]);

  const save = async (advanced: boolean) => {
    if (!draft) return;
    const now = new Date().toISOString();
    const saved = await useMaterialStore.getState().save({ ...draft, id: createId('mat'), createdAt: now });
    useStatusStore.getState().setMessage(`“${saved.name}” staat in de materialenbibliotheek. Sleep het naar een oppervlak of kies het bij een productonderdeel.`);
    close();
    if (advanced) useMaterialStore.getState().openEditor(saved);
  };

  if (kind === 'choose') {
    const go = (w: 'floor' | 'wallpaper') => {
      close();
      useMaterialStore.getState().setWizard(w);
    };
    return (
      <Dialog title="Material Studio" onClose={close} wide>
        <p>Wat wil je toevoegen? Je hebt alleen een foto (of webshoplink) en de werkelijke maat nodig.</p>
        <div className="studio-launch">
          <button type="button" onClick={() => go('floor')} data-testid="studio-floor">
            <Grid2x2 size={20} />
            <strong>Vloer</strong>
            <span className="muted small">PVC, laminaat, parket, massief hout, tegels, natuursteen, tapijt. Plankmaat, patroon, vellingkant en plankvariatie.</span>
          </button>
          <button type="button" onClick={() => go('wallpaper')} data-testid="studio-wallpaper">
            <Wallpaper size={20} />
            <strong>Behang</strong>
            <span className="muted small">Van een webshoplink of patroonafbeelding: rolbreedte, rollengte, rapport, aansluiting en verspringing op ware grootte.</span>
          </button>
          <button type="button" onClick={() => setKind('other')} data-testid="studio-other">
            <Layers size={20} />
            <strong>Ander materiaal</strong>
            <span className="muted small">Fluweel, linnen, bouclé, leer, beton, stuc, natuursteen, metaal, vloerkleden, fineer en meer.</span>
          </button>
        </div>
      </Dialog>
    );
  }

  const canNext = [!!source, !!W && !!category && (!tooFlat || acceptFlat), !!processed && !!stored, !!draft][step];

  return (
    <Dialog
      title="Material Studio · ander materiaal"
      onClose={close}
      wide
      footer={
        <>
          <span className="wiz-steps">
            {STEPS.map((s, i) => (
              <span key={s} className={i === step ? 'on' : i < step ? 'done' : ''}>
                {i < step ? <Check size={11} /> : i + 1} {s}
              </span>
            ))}
          </span>
          <span className="spacer" />
          {busy && (
            <span className="muted small">
              <Loader2 size={13} className="spin" /> {busy}
            </span>
          )}
          {step > 0 && (
            <button type="button" className="btn" onClick={() => { setError(''); setStep(step - 1); }}>
              Vorige
            </button>
          )}
          {step < 3 && (
            <button type="button" className="btn primary" disabled={!canNext} onClick={() => { setError(''); setStep(step + 1); }} data-testid="mstudio-next">
              Volgende
            </button>
          )}
          {step === 3 && (
            <>
              <button type="button" className="btn" disabled={!draft} onClick={() => void save(true)}>
                Opslaan en verder in de editor
              </button>
              <button type="button" className="btn primary" disabled={!draft} onClick={() => void save(false)} data-testid="mstudio-save">
                Opslaan in bibliotheek
              </button>
            </>
          )}
        </>
      }
    >
      <div className="floor-wizard">
        {error && <p className="warn-note">{error}</p>}
        {step === 0 && (
          <div className="wiz-step wiz-cols">
            <div>
              <p>Maak een foto recht van boven, bij gelijkmatig daglicht, zonder flits. Leg er voor de maat een liniaal of meetlint naast.</p>
              <label className="drop-zone">
                <ImagePlus size={22} />
                <span>{file ? file.name : 'Kies een foto van het materiaal'}</span>
                <input type="file" accept={IMAGE_ACCEPT} hidden aria-label="Materiaalfoto kiezen" onChange={(e) => void choose(e.target.files?.[0], e.target.files?.[0]?.name ?? 'foto')} />
              </label>
              <div className="field-row">
                <label>of webshoplink</label>
                <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" aria-label="Webshoplink van het materiaal" />
                <button type="button" className="btn" disabled={!link.trim() || !!busy} onClick={() => void fetchLink()}>
                  <Globe size={14} /> Ophalen
                </button>
              </div>
              {fetched && (
                <div className="link-result">
                  <p className="small">
                    {fetched.name ? <strong>{fetched.name.value}</strong> : 'Geen productnaam gevonden'}
                    {fetched.price ? ` · € ${formatNumber(fetched.price.value, 2)}` : ''}
                  </p>
                  {fetched.notes.map((n) => (
                    <p key={n} className="warn-note small">{n}</p>
                  ))}
                  {fetched.images.length > 1 && (
                    <div className="wiz-thumbs">
                      {fetched.images.map((im, i) => (
                        <button key={im.url} type="button" className="thumb-pick" onClick={() => void choose(im.blob, `afbeelding ${i + 1} van de pagina`)} aria-label={`Afbeelding ${i + 1} gebruiken`}>
                          <img src={URL.createObjectURL(im.blob)} alt="" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {tooFlat && <p className="warn-note small">Deze foto heeft vrijwel geen detail (egaal, wazig of overbelicht). Maak een scherpere foto bij gelijkmatig licht.</p>}
            </div>
            <div>
              <PxImg p={source} label={source ? `Origineel · ${source.width} × ${source.height} px (blijft bewaard)` : 'Nog geen foto'} />
              {file && (
                <div className="ai-box">
                  <button type="button" className="btn" disabled={!!busy} onClick={() => void runAi()} data-testid="mstudio-ai">
                    <Sparkles size={14} /> Herkennen met AI (optioneel)
                  </button>
                  {ai && (
                    <div className="link-result" data-testid="mstudio-ai-result">
                      <p className="small">
                        <span className="estimate-tag">AI-schatting</span> {ai.source}
                      </p>
                      <ul className="wiz-report">
                        {ai.category && <li>Soort: {MATERIAL_CATEGORIES.find((c) => c.id === ai.category)?.label}</li>}
                        {ai.gloss && <li>Glans: {GLOSS_LABELS[ai.gloss]}</li>}
                        {ai.color && <li>Kleur: <span className="swatch-dot" style={{ background: ai.color }} /> {ai.color}</li>}
                        {ai.relief && <li>Reliëf: {ai.relief}</li>}
                        {ai.readableWidth && <li>Leesbare maat: {formatNumber(ai.readableWidth.value * 100, 1)} cm (“{ai.readableWidth.evidence}”)</li>}
                        {ai.usable === false && <li className="warn">Volgens de AI minder geschikt als textuur.</li>}
                        {ai.problems.map((p) => (
                          <li key={p} className="warn">{p}</li>
                        ))}
                        {!ai.category && !ai.gloss && !ai.color && !ai.relief && !ai.problems.length && <li className="warn">De AI gaf geen bruikbare gegevens terug.</li>}
                        {ai.dropped.map((p) => (
                          <li key={p} className="muted">{p}</li>
                        ))}
                      </ul>
                      <button type="button" className="btn small" onClick={applyAi} disabled={aiApplied} data-testid="mstudio-ai-apply">
                        {aiApplied ? 'Overgenomen; controleer in de volgende stap' : 'Voorstel overnemen'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="wiz-step">
            <div className="field-row">
              <label>Soort</label>
              <select value={category} onChange={(e) => setCategory(e.target.value as MaterialCategory)} aria-label="Soort materiaal">
                {OTHER_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {MATERIAL_CATEGORIES.find((x) => x.id === c)?.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field-row">
              <label>Naam</label>
              <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Naam van het materiaal" />
            </div>
            <div className="field-row">
              <label>Werkelijke breedte van de foto (cm)</label>
              <input inputMode="decimal" value={width} onChange={(e) => setWidth(e.target.value)} placeholder="bijv. 30" aria-label="Werkelijke breedte van het getoonde stuk in cm" />
            </div>
            <p className="muted small">Meet hoe breed het stuk materiaal op de foto in werkelijkheid is. Zonder deze maat kan het niet op ware grootte worden getoond; er wordt geen maat aangenomen.</p>
            {!W && <p className="warn-note small">Vul de werkelijke breedte in om verder te gaan.</p>}
            {tooFlat && (
              <div className="warn-note small" data-testid="mstudio-flat">
                <p>Deze foto heeft vrijwel geen detail (egaal, wazig of overbelicht), dus de textuur wordt vlak. Een scherpere foto bij gelijkmatig licht werkt beter.</p>
                <label className="check-row">
                  <input type="checkbox" checked={acceptFlat} onChange={(e) => setAcceptFlat(e.target.checked)} /> Toch deze foto gebruiken
                </label>
              </div>
            )}
            <div className="field-row">
              <label>Glans</label>
              <select value={gloss} onChange={(e) => setGloss(e.target.value as Gloss | '')} aria-label="Glans">
                <option value="">Standaard voor deze soort</option>
                {(Object.keys(GLOSS_LABELS) as Gloss[]).map((g) => (
                  <option key={g} value={g}>
                    {GLOSS_LABELS[g]}
                  </option>
                ))}
              </select>
              {aiApplied && ai?.gloss === gloss && gloss && <span className="estimate-tag">AI-schatting</span>}
            </div>
            {FABRIC_CATEGORIES.includes(category) && <p className="muted small">Stoffen krijgen een zachte kijkhoekglans (sheen); fluweel het sterkst.</p>}
          </div>
        )}

        {step === 2 && (
          <div className="wiz-step wiz-cols">
            <div>
              <h4>Lokaal verwerken (geen externe dienst)</h4>
              <label className="check">
                <input type="checkbox" checked={trim} onChange={(e) => setTrim(e.target.checked)} /> Egale randen wegsnijden
              </label>
              <label className="check">
                <input type="checkbox" checked={lightFix} onChange={(e) => setLightFix(e.target.checked)} /> Belichting gelijktrekken
              </label>
              <label className="check">
                <input type="checkbox" checked={seamless} onChange={(e) => setSeamless(e.target.checked)} /> Naadloos maken (randen laten overvloeien)
              </label>
              <label className="check">
                <input type="checkbox" checked={maps} onChange={(e) => setMaps(e.target.checked)} /> Normal-, ruwheids-, hoogte- en AO-kaart schatten
              </label>
              {seams && (
                <p className="small" data-testid="mstudio-seams">
                  Naad bij herhaling: {Math.round(seams.horizontal * 1000) / 10}% / {Math.round(seams.vertical * 1000) / 10}% (binnen de foto {Math.round(seams.baseline * 1000) / 10}%)
                  {Math.max(seams.horizontal, seams.vertical) > seams.baseline * 3 + 0.02 ? ' · naad blijft zichtbaar' : ' · goed'}
                </p>
              )}
              {pxPerCm !== null && pxPerCm < 10 && <p className="warn-note small">Lage resolutie: {formatNumber(pxPerCm, 1)} pixels per cm. Van dichtbij wordt de textuur onscherp; maak een scherpere foto.</p>}
            </div>
            <div>
              <div className="wiz-thumbs">
                <PxImg p={source} label="Origineel" />
                <PxImg p={processed} label="Textuur (één herhaling)" testId="mstudio-processed" />
              </div>
              {maps && (
                <div className="maps-row" data-testid="mstudio-maps">
                  {pbr.normal ? (
                    <>
                      <AssetImg id={pbr.normal.assetId} label="Normal (geschat)" />
                      <AssetImg id={pbr.roughness!.assetId} label="Ruwheid (geschat)" />
                      <AssetImg id={pbr.ao!.assetId} label="AO (geschat)" />
                    </>
                  ) : (
                    <p className="muted small">Kaarten schatten…</p>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="wiz-step">
            {draft ? (
              <>
                <p>
                  {draft.name} · één herhaling {formatNumber(W * 100, 1)} × {formatNumber((draft.texture?.height ?? 0) * 100, 1)} cm
                </p>
                <MaterialPreview material={draft} />
                <ul className="wiz-report">
                  <li>Origineel bewaard; textuur is een bewerkte kopie.</li>
                  {maps && <li className="approx">Technische kaarten: geschat uit de foto.</li>}
                  {aiApplied && <li className="approx">Soort/glans/kleur: voorgesteld door AI, door jou bevestigd.</li>}
                </ul>
              </>
            ) : (
              <p className="muted">Bezig met opslaan…</p>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
