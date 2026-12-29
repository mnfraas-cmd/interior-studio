import { useEffect, useMemo, useState } from 'react';
import { Check, ImagePlus, Sun, Moon, Grid2x2, Eye } from 'lucide-react';
import { autoCrop, crop, grainOrientation, makeSeamless, perspectiveSuggestion, pickDiverse, plankVariants, resize, rotateCrop, tileVariants } from '../../core/floorProcess';
import { correctLighting } from '../../core/materialMaps';
import { generateEstimatedMaps } from './pbrGenerate';
import type { PbrMaps } from '../../model/materials';
import { patternWarnings } from '../../core/patterns';
import { processTexture, type Pixels } from '../../core/textureProcess';
import { DEFAULT_EDITS, LAYOUT_PATTERNS, type LayoutPattern, type Material, type MaterialCategory } from '../../model/materials';
import { newLayout, newMaterial } from '../../model/validateMaterial';
import { storeMaterialFile, useMaterialStore } from '../../store/materialStore';
import { useStatusStore } from '../../store/projectActions';
import { createId } from '../../core/ids';
import { Dialog } from '../Dialog';
import { FloorPreview, type PreviewLight, type PreviewView } from './FloorPreview';
import { assetPixels, canvasToBlob, IMAGE_ACCEPT, isImageFile, pixelsToCanvas } from './imageUtils';

/**
 * Vloerwizard (fase 6B): van een foto van een vloerstaal naar een vloer op ware grootte.
 * 1 staal uploaden · 2 type · 3 maten · 4 patroon · 5 controleren en toepassen.
 * Het origineel blijft altijd bewaard; automatisch gemaakte variaties zijn een benadering.
 */

type FloorType = 'pvc' | 'laminaat' | 'parket' | 'massief' | 'tegels' | 'natuursteen' | 'tapijt';

const TYPES: { id: FloorType; label: string; category: MaterialCategory; unit: 'plank' | 'tile' | null }[] = [
  { id: 'pvc', label: 'PVC', category: 'vinyl', unit: 'plank' },
  { id: 'laminaat', label: 'Laminaat', category: 'laminate', unit: 'plank' },
  { id: 'parket', label: 'Parket', category: 'parquet', unit: 'plank' },
  { id: 'massief', label: 'Massief hout', category: 'wood', unit: 'plank' },
  { id: 'tegels', label: 'Tegels', category: 'tile', unit: 'tile' },
  { id: 'natuursteen', label: 'Natuursteen', category: 'stone', unit: 'tile' },
  { id: 'tapijt', label: 'Tapijt', category: 'carpet', unit: null },
];

const STEPS = ['Staal', 'Type', 'Maten', 'Patroon', 'Controleren'];

interface Processed {
  base: Pixels;
  angle: number;
  coherence: number;
  rotated: boolean;
  cropped: boolean;
  perspective: ReturnType<typeof perspectiveSuggestion>;
  variants: Pixels[];
  assumedScale: boolean;
  stitched: boolean;
  avgColor: string;
}

const mm = (v: string) => {
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n / 1000 : 0;
};

function average(p: Pixels): string {
  let r = 0;
  let g = 0;
  let b = 0;
  const n = p.width * p.height;
  for (let i = 0; i < n; i += 1) {
    r += p.data[i * 4];
    g += p.data[i * 4 + 1];
    b += p.data[i * 4 + 2];
  }
  const h = (v: number) => Math.round(v / n).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

function PixelsView({ p, label }: { p: Pixels | null; label: string }) {
  const url = useMemo(() => (p ? pixelsToCanvas(p.width * p.height > 1200 * 1200 ? resize(p, 1200, Math.round((1200 * p.height) / p.width)) : p).toDataURL('image/jpeg', 0.85) : null), [p]);
  return <figure className="wiz-img">{url ? <img src={url} alt={label} /> : <div className="wiz-empty" />}<figcaption>{label}</figcaption></figure>;
}

export function FloorWizardDialog() {
  const open = useMaterialStore((s) => s.wizard === 'floor');
  return open ? <Wizard /> : null;
}

function Wizard() {
  const close = () => useMaterialStore.getState().setWizard(null);
  const [step, setStep] = useState(0);
  const [file, setFile] = useState<{ assetId: string; name: string; mimeType: string; bytes: number } | null>(null);
  const [source, setSource] = useState<Pixels | null>(null);
  const [type, setType] = useState<FloorType>('pvc');
  const [name, setName] = useState('');
  const [length, setLength] = useState('');
  const [width, setWidth] = useState('');
  const [joint, setJoint] = useState('');
  const [jointColor, setJointColor] = useState('#b9b4ab');
  const [bevel, setBevel] = useState<'none' | 'micro' | 'v'>('none');
  const [sampleWidth, setSampleWidth] = useState('');
  const [pattern, setPattern] = useState<LayoutPattern>('random');
  const [variation, setVariation] = useState(0.35);
  const [autoStraighten, setAutoStraighten] = useState(true);
  const [autoTrim, setAutoTrim] = useState(true);
  const [applyPerspective, setApplyPerspective] = useState(false);
  const [lightFix, setLightFix] = useState(false);
  const [estimateRelief, setEstimateRelief] = useState(true);
  const [pbrMaps, setPbrMaps] = useState<PbrMaps>({});
  const [processed, setProcessed] = useState<Processed | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<PreviewView>('top');
  const [light, setLight] = useState<PreviewLight>('daylight');
  const [area, setArea] = useState(6);

  const info = TYPES.find((t) => t.id === type)!;
  const unit = info.unit;
  const L = mm(length);
  const W = mm(width);
  const J = unit === 'tile' ? mm(joint) : 0;
  const sw = mm(sampleWidth) || null;
  const layoutSpec = unit ? { ...newLayout(unit), width: W, length: L, joint: J, pattern } : null;
  const warnings = layoutSpec && W > 0 && L > 0 ? patternWarnings(layoutSpec) : [];
  const dimsOk = unit ? L > 0 && W > 0 && L >= W : !!sw;

  // Stap 5: automatische verwerking.
  useEffect(() => {
    if (step !== 4 || !source) return;
    let cancelled = false;
    setBusy(true);
    setError(null);
    const run = () => {
      try {
        let p = source;
        let cropped = false;
        if (autoTrim) {
          const c = autoCrop(p);
          if (c.x0 > 0 || c.y0 > 0 || c.x1 < p.width || c.y1 < p.height) {
            p = crop(p, c);
            cropped = true;
          }
        }
        let angle = 0;
        let coherence = 0;
        let rotated = false;
        if (unit === 'plank') {
          const g = grainOrientation(p);
          angle = g.angle;
          coherence = g.coherence;
          // Nerf horizontaal leggen (langs de plank). Alleen bij een duidelijke richting.
          if (autoStraighten && coherence > 0.2 && Math.abs(angle) > 0.5) {
            p = rotateCrop(p, -angle);
            rotated = true;
          }
        }
        const perspective = unit ? perspectiveSuggestion(p) : null;
        if (applyPerspective && perspective) p = processTexture(p, { ...DEFAULT_EDITS, quad: perspective.quad }, 2048);
        if (lightFix) p = correctLighting(p, 0.85);
        let variants: Pixels[] = [];
        let assumedScale = false;
        let stitched = false;
        if (unit === 'plank') {
          // Meer kandidaten dan nodig; daarna de vier die onderling het meest verschillen (fase 8).
          const r = plankVariants(p, { length: L, width: W, count: 12, sampleWidth: sw });
          variants = pickDiverse(r.variants, 4);
          assumedScale = r.assumedScale;
          stitched = r.stitched;
        } else if (unit === 'tile') {
          variants = tileVariants(p, { width: W, length: L, count: 4 });
          if (!variants.length) variants = [p];
        } else {
          variants = [makeSeamless(p.width > 2048 ? resize(p, 2048, Math.round((2048 * p.height) / p.width)) : p)];
        }
        if (!cancelled) setProcessed({ base: p, angle, coherence, rotated, cropped, perspective, variants, assumedScale, stitched, avgColor: average(p) });
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'De verwerking is mislukt.');
      } finally {
        if (!cancelled) setBusy(false);
      }
    };
    const t = window.setTimeout(run, 30);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [step, source, unit, L, W, sw, autoStraighten, autoTrim, applyPerspective, lightFix]);

  // Varianten opslaan zodra de verwerking klaar is (los van naam, patroon en variatie).
  const [stored, setStored] = useState<{ assetId: string; mimeType: string; bytes: number; name: string; px: Pixels }[] | null>(null);
  useEffect(() => {
    setStored(null);
    if (!processed) return;
    let cancelled = false;
    void (async () => {
      const out = [];
      for (let i = 0; i < processed.variants.length; i += 1) {
        const blob = await canvasToBlob(pixelsToCanvas(processed.variants[i]));
        out.push({ ...(await storeMaterialFile(blob, `vloer variant ${i + 1}`)), name: `variant ${i + 1}`, px: processed.variants[i] });
      }
      if (!cancelled) setStored(out);
      if (!cancelled && estimateRelief && out[0]) {
        const surf = newMaterial(info.category).surface;
        const maps = await generateEstimatedMaps(out[0].px, { relief: surf.relief, name: 'vloer' });
        if (!cancelled) setPbrMaps(maps);
      } else if (!cancelled) setPbrMaps({});
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [processed, estimateRelief]);

  // Concept-materiaal voor de voorvertoning en om op te slaan.
  const draft = useMemo<Material | null>(() => {
    if (!processed || !file || !stored?.length) return null;
    const m = newMaterial(info.category, name.trim() || `${info.label} ${unit ? `${Math.round(L * 1000)} × ${Math.round(W * 1000)} mm` : ''}`.trim());
    m.id = `mat-wizard-${file.assetId}`;
    m.color = processed.avgColor;
    m.images = [{ assetId: file.assetId, role: 'swatch', name: file.name, mimeType: file.mimeType, bytes: file.bytes }];
    const first = stored[0];
    const texW = unit ? L : sw ?? 0;
    const texH = unit ? W : sw ? (sw * first.px.height) / first.px.width : 0;
    m.pbr = estimateRelief ? pbrMaps : {};
    m.texture = { assetId: first.assetId, sourceAssetId: file.assetId, width: texW || null, height: texH || null, edits: DEFAULT_EDITS, pixelWidth: first.px.width, pixelHeight: first.px.height };
    if (unit && layoutSpec) {
      m.layout = {
        ...layoutSpec,
        seed: 4242,
        jointColor: unit === 'tile' ? jointColor : '#3a3026',
        bevel: bevel === 'v' ? 0.003 : bevel === 'micro' ? 0.0012 : 0,
        colorVariation: variation,
        variants: stored.slice(1).map((v) => ({ assetId: v.assetId, name: v.name, mimeType: v.mimeType, bytes: v.bytes })),
      };
    } else {
      m.layout = null;
    }
    m.notes = [
      'Gemaakt met de vloerwizard. Het originele staal staat bij de afbeeldingen.',
      unit === 'plank' ? 'Plankvariaties zijn automatisch uit één staal gesneden en zijn een benadering, geen foto’s van echte planken.' : '',
      processed.assumedScale ? 'De breedte van het staal was niet opgegeven: aangenomen is dat het staal één planklengte breed is (voorbeeldschaal). De plankmaat zelf is wel exact.' : '',
      processed.stitched ? 'De plank is langer dan het staal: stukken zijn aaneengezet.' : '',
      estimateRelief && pbrMaps.normal ? 'Reliëf-, ruwheids- en AO-kaarten zijn lokaal geschat uit het staal (geen fabrikantgegevens).' : '',
      lightFix ? 'Belichting van de foto gelijkgetrokken (lichtcorrectie).' : '',
      processed.rotated ? `Rechtgezet: nerf stond ${processed.angle.toFixed(1).replace('.', ',')}° scheef.` : '',
    ]
      .filter(Boolean)
      .join('\n');
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [processed, stored, file, name, jointColor, bevel, variation, pattern, J, L, W, sw, type, pbrMaps, estimateRelief, lightFix]);

  const choose = async (f: File | undefined) => {
    if (!f) return;
    if (!isImageFile(f)) {
      setError('Kies een PNG-, JPEG- of WebP-afbeelding.');
      return;
    }
    setError(null);
    const s = await storeMaterialFile(f, f.name);
    setFile({ assetId: s.assetId, name: f.name, mimeType: s.mimeType, bytes: s.bytes });
    setSource(await assetPixels(s.assetId, 2048));
    if (!name) setName(f.name.replace(/\.[a-z0-9]+$/i, ''));
  };

  const save = async (andApply: boolean) => {
    if (!draft) return;
    const now = new Date().toISOString();
    const saved = await useMaterialStore.getState().save({ ...draft, id: createId('mat'), createdAt: now });
    useStatusStore.getState().setMessage(`“${saved.name}” staat in de materialenbibliotheek.`);
    close();
    if (andApply) useMaterialStore.getState().setApplyFloor(saved.id);
  };

  const patterns = unit ? LAYOUT_PATTERNS.filter((p) => p.for.includes(unit)) : [];
  const canNext = [!!source, true, dimsOk, true, !!draft][step];

  return (
    <Dialog
      title="Vloer toevoegen vanuit een staal"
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
          {step > 0 && (
            <button type="button" className="btn" onClick={() => setStep(step - 1)}>
              Vorige
            </button>
          )}
          {step < 4 && (
            <button type="button" className="btn primary" disabled={!canNext} onClick={() => setStep(step + 1)}>
              Volgende
            </button>
          )}
          {step === 4 && (
            <>
              <button type="button" className="btn" disabled={!draft || busy} onClick={() => void save(false)}>
                Opslaan in bibliotheek
              </button>
              <button type="button" className="btn primary" disabled={!draft || busy} onClick={() => void save(true)}>
                Opslaan en toepassen…
              </button>
            </>
          )}
        </>
      }
    >
      <div className="floor-wizard">
        {error && <p className="warn-note">{error}</p>}

        {step === 0 && (
          <div className="wiz-step">
            <p>Upload een foto of scan van het vloerstaal. Liefst recht van boven, bij daglicht, zonder schaduw. Het origineel wordt altijd bewaard.</p>
            <label className="drop-zone">
              <ImagePlus size={22} />
              <span>{file ? file.name : 'Kies een afbeelding'}</span>
              <input type="file" accept={IMAGE_ACCEPT} hidden aria-label="Vloerstaal kiezen" onChange={(e) => void choose(e.target.files?.[0])} />
            </label>
            {source && <PixelsView p={source} label={`Origineel · ${source.width} × ${source.height} px`} />}
          </div>
        )}

        {step === 1 && (
          <div className="wiz-step">
            <p>Wat voor vloer is het?</p>
            <div className="choice-grid">
              {TYPES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`choice${type === t.id ? ' on' : ''}`}
                  onClick={() => {
                    setType(t.id);
                    setPattern(t.unit === 'tile' ? 'straight' : 'random');
                    setVariation(t.unit === 'tile' ? 0.1 : 0.35);
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className="field-row">
              <label>Naam</label>
              <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Naam van de vloer" />
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="wiz-step">
            {unit ? (
              <>
                <p>Vul de maten van één {unit === 'plank' ? 'plank' : 'tegel'} in, zoals de fabrikant ze opgeeft. Er wordt niets geschat of afgerond.</p>
                <div className="field-row">
                  <label>Lengte (mm)</label>
                  <input inputMode="decimal" value={length} onChange={(e) => setLength(e.target.value)} aria-label={unit === 'plank' ? 'Lengte plank in mm' : 'Lengte tegel in mm'} placeholder={unit === 'plank' ? 'bijv. 1220' : 'bijv. 600'} />
                </div>
                <div className="field-row">
                  <label>Breedte (mm)</label>
                  <input inputMode="decimal" value={width} onChange={(e) => setWidth(e.target.value)} aria-label={unit === 'plank' ? 'Breedte plank in mm' : 'Breedte tegel in mm'} placeholder={unit === 'plank' ? 'bijv. 180' : 'bijv. 300'} />
                </div>
                {L > 0 && W > 0 && L < W && <p className="warn-note small">De lengte is kleiner dan de breedte. Wissel de maten om.</p>}
                {unit === 'tile' ? (
                  <>
                    <div className="field-row">
                      <label>Voeg (mm)</label>
                      <input inputMode="decimal" value={joint} onChange={(e) => setJoint(e.target.value)} aria-label="Voegbreedte in mm" placeholder="bijv. 3" />
                    </div>
                    <div className="field-row">
                      <label>Voegkleur</label>
                      <input type="color" value={jointColor} onChange={(e) => setJointColor(e.target.value)} aria-label="Voegkleur" />
                    </div>
                  </>
                ) : (
                  <div className="field-row">
                    <label>Vellingkant</label>
                    <select value={bevel} onChange={(e) => setBevel(e.target.value as typeof bevel)} aria-label="Vellingkant">
                      <option value="none">Geen (strak)</option>
                      <option value="micro">Microvelling</option>
                      <option value="v">V-groef</option>
                    </select>
                  </div>
                )}
                <div className="field-row">
                  <label>Breedte staal (mm)</label>
                  <input inputMode="decimal" value={sampleWidth} onChange={(e) => setSampleWidth(e.target.value)} aria-label="Werkelijke breedte van het staal op de foto in mm" placeholder="optioneel" />
                </div>
                <p className="muted small">Optioneel: hoe breed is het staal op de foto in werkelijkheid? Dan klopt ook de grootte van de nerf. Zonder deze maat kloppen de plankmaten wel, maar is de nerfgrootte een voorbeeldschaal.</p>
              </>
            ) : (
              <>
                <p>Tapijt heeft geen planken of tegels. Om het op ware grootte te tonen, is de werkelijke breedte van het staal op de foto nodig.</p>
                <div className="field-row">
                  <label>Breedte staal (mm)</label>
                  <input inputMode="decimal" value={sampleWidth} onChange={(e) => setSampleWidth(e.target.value)} aria-label="Werkelijke breedte van het staal op de foto in mm" placeholder="verplicht, bijv. 300" />
                </div>
              </>
            )}
          </div>
        )}

        {step === 3 && (
          <div className="wiz-step">
            {unit ? (
              <>
                <p>Kies het legpatroon.</p>
                <div className="choice-grid">
                  {patterns.map((p) => (
                    <button key={p.id} type="button" className={`choice${pattern === p.id ? ' on' : ''}`} onClick={() => setPattern(p.id)}>
                      {p.label}
                    </button>
                  ))}
                </div>
                {warnings.map((w) => (
                  <p key={w} className="warn-note small">{w}</p>
                ))}
                <div className="field-row">
                  <label>Variatie</label>
                  <input type="range" min={0} max={1} step={0.05} value={variation} onChange={(e) => setVariation(Number(e.target.value))} aria-label="Kleurvariatie tussen planken of tegels" />
                </div>
              </>
            ) : (
              <p>Tapijt wordt als doorlopende textuur gelegd. Geen patroon nodig.</p>
            )}
          </div>
        )}

        {step === 4 && (
          <div className="wiz-step wiz-review">
            <div className="wiz-cols">
              <div>
                <h4>Automatische verwerking</h4>
                <label className="check">
                  <input type="checkbox" checked={autoTrim} onChange={(e) => setAutoTrim(e.target.checked)} /> Egale randen wegsnijden
                </label>
                {unit === 'plank' && (
                  <label className="check">
                    <input type="checkbox" checked={autoStraighten} onChange={(e) => setAutoStraighten(e.target.checked)} /> Nerf recht leggen
                  </label>
                )}
                <label className="check">
                  <input type="checkbox" checked={lightFix} onChange={(e) => setLightFix(e.target.checked)} /> Belichting gelijktrekken (lichtval of schaduw op de foto)
                </label>
                <label className="check">
                  <input type="checkbox" checked={estimateRelief} onChange={(e) => setEstimateRelief(e.target.checked)} /> Reliëf, glansverschil en AO schatten uit het staal
                </label>
                {busy && <p className="muted">Bezig met verwerken…</p>}
                {processed && (
                  <ul className="wiz-report" data-testid="wizard-report">
                    {unit === 'plank' && (
                      <li>
                        Nerfrichting: {processed.coherence > 0.2 ? `${processed.angle.toFixed(1).replace('.', ',')}°` : 'geen duidelijke richting'}
                        {processed.rotated ? ' · rechtgezet' : ''}
                      </li>
                    )}
                    <li>{processed.cropped ? 'Randen weggesneden' : 'Geen randen weggesneden'}</li>
                    {processed.perspective ? (
                      <li className="warn">
                        Mogelijk schuin gefotografeerd (nerf boven en onder verschilt {Math.abs(processed.perspective.difference).toFixed(1).replace('.', ',')}°).{' '}
                        <label className="check inline">
                          <input type="checkbox" checked={applyPerspective} onChange={(e) => setApplyPerspective(e.target.checked)} /> Perspectief corrigeren
                        </label>
                      </li>
                    ) : (
                      unit && <li>Geen perspectiefvertekening gevonden</li>
                    )}
                    <li>
                      {processed.variants.length} {unit === 'plank' ? 'plankvariaties' : unit === 'tile' ? 'tegelvariaties' : 'naadloze textuur'} · kleuren uit het origineel
                    </li>
                    {processed.assumedScale && <li className="warn">Breedte van het staal onbekend: nerfgrootte is een voorbeeldschaal (plankmaat is exact).</li>}
                    {processed.stitched && <li className="warn">Plank langer dan het staal: stukken aaneengezet.</li>}
                    {unit === 'plank' && <li className="approx">Benadering: de variaties zijn uit één staal gesneden en de meest verschillende zijn gekozen.</li>}
                    {estimateRelief && <li className="approx">{pbrMaps.normal ? 'Reliëf, ruwheid en AO: geschat uit de foto' : 'Reliëf schatten…'}</li>}
                  </ul>
                )}
                <div className="wiz-thumbs">
                  <PixelsView p={source} label="Origineel" />
                  {processed?.variants.map((v, i) => (
                    <PixelsView key={i} p={v} label={unit === 'plank' ? `Plank ${i + 1}` : unit === 'tile' ? `Tegel ${i + 1}` : 'Textuur'} />
                  ))}
                </div>
              </div>
              <div>
                <h4>Voorvertoning</h4>
                <div className="seg">
                  <button type="button" className={view === 'top' ? 'on' : ''} onClick={() => setView('top')}>
                    <Grid2x2 size={13} /> Bovenaanzicht
                  </button>
                  <button type="button" className={view === 'perspective' ? 'on' : ''} onClick={() => setView('perspective')}>
                    <Eye size={13} /> Perspectief
                  </button>
                  <button type="button" className={light === 'daylight' ? 'on' : ''} onClick={() => setLight('daylight')}>
                    <Sun size={13} /> Daglicht
                  </button>
                  <button type="button" className={light === 'warm' ? 'on' : ''} onClick={() => setLight('warm')}>
                    <Moon size={13} /> Warm licht
                  </button>
                </div>
                {draft ? <FloorPreview material={draft} area={area} view={view} light={light} /> : <div className="floor-preview empty">Voorvertoning wordt gemaakt…</div>}
                <div className="field-row">
                  <label>Oppervlak</label>
                  <input type="range" min={2} max={20} step={1} value={area} onChange={(e) => setArea(Number(e.target.value))} aria-label="Oppervlak van de voorvertoning in m²" />
                  <span className="muted">{area} m²</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
