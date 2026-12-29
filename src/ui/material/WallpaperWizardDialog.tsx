import { useEffect, useMemo, useState } from 'react';
import { Check, Globe, ImagePlus, Loader2 } from 'lucide-react';
import { fetchMaterialLink, type MaterialLinkResult } from '../../import/materialLink';
import { crop, detectRepeats, resize } from '../../core/floorProcess';
import { createId } from '../../core/ids';
import { formatNumber } from '../../core/units';
import type { Pixels } from '../../core/textureProcess';
import { wallpaperChecks } from '../../core/wallpaper';
import { DEFAULT_EDITS, type Material, type WallpaperMatch } from '../../model/materials';
import { newMaterial } from '../../model/validateMaterial';
import { storeMaterialFile, useMaterialStore } from '../../store/materialStore';
import { useStatusStore } from '../../store/projectActions';
import { Dialog } from '../Dialog';
import { assetPixels, canvasToBlob, IMAGE_ACCEPT, isImageFile, pixelsToCanvas } from './imageUtils';
import { MaterialPreview } from './MaterialSwatch';

/**
 * Behang-wizard (fase 6B): afbeelding, rolbreedte, rapport en aansluiting, dan een voorstel
 * voor de uitsnede van één rapport. De gebruiker bevestigt de uitsnede; de geavanceerde
 * materiaaleditor blijft beschikbaar voor alles wat hier niet kan.
 */

const STEPS = ['Afbeelding', 'Rol en rapport', 'Uitsnede', 'Controleren'];

type CropChoice = { id: string; label: string; note: string; nx: number; ny: number };

const cm = (v: string) => {
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n / 100 : 0;
};

export function WallpaperWizardDialog() {
  const open = useMaterialStore((s) => s.wizard === 'wallpaper');
  return open ? <Wizard /> : null;
}

function Thumb({ p, nx = 1, ny = 1, label }: { p: Pixels | null; nx?: number; ny?: number; label: string }) {
  const url = useMemo(() => {
    if (!p) return null;
    const s = Math.min(1, 900 / p.width);
    return pixelsToCanvas(s < 1 ? resize(p, Math.round(p.width * s), Math.round(p.height * s)) : p).toDataURL('image/jpeg', 0.85);
  }, [p]);
  return (
    <figure className="wiz-img">
      <div className="crop-frame">
        {url && <img src={url} alt={label} />}
        {(nx > 1 || ny > 1) && <div className="crop-box" style={{ width: `${100 / nx}%`, height: `${100 / ny}%` }} />}
      </div>
      <figcaption>{label}</figcaption>
    </figure>
  );
}

function Wizard() {
  const close = () => useMaterialStore.getState().setWizard(null);
  const [step, setStep] = useState(0);
  const [file, setFile] = useState<{ assetId: string; name: string; mimeType: string; bytes: number } | null>(null);
  const [source, setSource] = useState<Pixels | null>(null);
  const [name, setName] = useState('');
  const [rollWidth, setRollWidth] = useState('');
  const [rollLength, setRollLength] = useState('');
  const [repeat, setRepeat] = useState('');
  const [match, setMatch] = useState<WallpaperMatch>('straight');
  const [perRoll, setPerRoll] = useState(1);
  const [choice, setChoice] = useState('detected');
  const [stored, setStored] = useState<{ assetId: string; mimeType: string; bytes: number; px: Pixels; key: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Fase 8.2: gegevens van een webshoplink.
  const [link, setLink] = useState('');
  const [fetched, setFetched] = useState<MaterialLinkResult | null>(null);
  const [fetching, setFetching] = useState(false);
  const [specOffset, setSpecOffset] = useState<number | null>(null);

  const RW = cm(rollWidth);
  const RL = cm(rollLength) * 100;
  const R = cm(repeat);
  const detected = useMemo(() => (source ? detectRepeats(resize(source, Math.min(400, source.width), Math.max(2, Math.round((Math.min(400, source.width) * source.height) / source.width)))) : null), [source]);

  const choices: CropChoice[] = useMemo(() => {
    const out: CropChoice[] = [];
    if (detected && (detected.vertical > 1 || detected.horizontal > 1))
      out.push({ id: 'detected', label: `Eén rapport (voorstel)`, note: `De afbeelding lijkt ${detected.horizontal} × ${detected.vertical} keer hetzelfde patroon te bevatten. Voorstel: één rapport uitsnijden.`, nx: detected.horizontal, ny: detected.vertical });
    out.push({ id: 'whole', label: 'Hele afbeelding is één rapport', note: 'Gebruik de afbeelding zoals hij is.', nx: 1, ny: 1 });
    out.push({ id: 'half-v', label: 'Bovenste helft', note: 'Als de afbeelding twee rapporten boven elkaar bevat.', nx: 1, ny: 2 });
    out.push({ id: 'half-h', label: 'Linkerhelft', note: 'Als de afbeelding twee rapporten naast elkaar bevat.', nx: 2, ny: 1 });
    return out;
  }, [detected]);
  const current = choices.find((c) => c.id === choice) ?? choices[0];
  const cropped = useMemo(() => (source ? crop(source, { x0: 0, y0: 0, x1: Math.round(source.width / current.nx), y1: Math.round(source.height / current.ny) }) : null), [source, current]);

  // Textuur = één rapport: breedte = rolbreedte / herhalingen over de rol, hoogte = rapport.
  const texW = RW > 0 ? RW / perRoll : 0;
  const texH = R;
  const imgAspect = cropped ? cropped.width / cropped.height : 0;
  const specAspect = texW > 0 && texH > 0 ? texW / texH : 0;
  const distortion = imgAspect && specAspect ? Math.abs(imgAspect / specAspect - 1) : 0;

  const missing: string[] = [];
  if (!RW) missing.push('rolbreedte');
  if (!R && match !== 'free') missing.push('patroonrapport');

  useEffect(() => {
    if (step !== 3 || !cropped) return;
    const key = `${choice}:${cropped.width}x${cropped.height}`;
    if (stored?.key === key) return;
    let cancelled = false;
    void (async () => {
      const px = cropped.width > 2048 ? resize(cropped, 2048, Math.round((2048 * cropped.height) / cropped.width)) : cropped;
      const s = await storeMaterialFile(await canvasToBlob(pixelsToCanvas(px)), 'behang rapport');
      if (!cancelled) setStored({ ...s, px, key });
    })();
    return () => {
      cancelled = true;
    };
  }, [step, cropped, choice, stored]);

  const draft = useMemo<Material | null>(() => {
    if (!file || !stored || !RW) return null;
    const m = newMaterial('wallpaper', name.trim() || 'Behang');
    m.id = `mat-wizard-${stored.assetId}`;
    m.images = [{ assetId: file.assetId, role: 'texture', name: file.name, mimeType: file.mimeType, bytes: file.bytes }];
    const h = texH || (texW * stored.px.height) / stored.px.width;
    m.texture = { assetId: stored.assetId, sourceAssetId: file.assetId, width: texW, height: h, edits: DEFAULT_EDITS, pixelWidth: stored.px.width, pixelHeight: stored.px.height };
    m.wallpaper = { kind: 'pattern', rollWidth: RW, rollLength: RL || null, patternRepeat: R || null, horizontalRepeat: texW, match, offset: match === 'offset' && R ? specOffset ?? R / 2 : 0, direction: 'vertical' };
    if (fetched) {
      m.url = fetched.url;
      m.brand = fetched.brand?.value ?? '';
      m.sku = fetched.sku?.value ?? '';
      m.shop = fetched.shop?.value ?? '';
      if (fetched.price?.value != null) {
        m.price = fetched.price.value;
        m.priceUnit = 'roll';
      }
    }
    m.notes = ['Gemaakt met de behang-wizard.', current.id === 'detected' ? 'Uitsnede van één rapport automatisch voorgesteld en bevestigd.' : `Uitsnede: ${current.label.toLowerCase()}.`, R ? '' : 'Geen patroonrapport opgegeven: de hoogte volgt uit de verhouding van de afbeelding.', fetched ? `Gegevens van ${fetched.url}; rol- en rapportgegevens zijn door jou gecontroleerd. Het motief is de originele afbeelding, niet bewerkt met AI.` : ''].filter(Boolean).join('\n');
    return m;
  }, [file, stored, name, RW, RL, R, match, texW, texH, current, fetched, specOffset]);

  const checks = draft ? wallpaperChecks(draft) : [];

  const choose = async (f: File | undefined) => {
    if (!f) return;
    if (!isImageFile(f)) return setError('Kies een PNG-, JPEG- of WebP-afbeelding.');
    setError(null);
    const s = await storeMaterialFile(f, f.name);
    setFile({ assetId: s.assetId, name: f.name, mimeType: s.mimeType, bytes: s.bytes });
    setSource(await assetPixels(s.assetId, 2048));
    if (!name) setName(f.name.replace(/\.[a-z0-9]+$/i, ''));
    setChoice('detected');
  };

  const fetchLink = async () => {
    if (!link.trim()) return;
    setFetching(true);
    setError(null);
    try {
      const r = await fetchMaterialLink(link.trim());
      setFetched(r);
      const cmText = (v: number | undefined) => (v ? String(Math.round(v * 10000) / 100).replace('.', ',') : '');
      if (r.name?.value) setName(r.name.value);
      if (r.specs.rollWidth) setRollWidth(cmText(r.specs.rollWidth.value));
      if (r.specs.rollLength) setRollLength(String(Math.round(r.specs.rollLength.value * 100) / 100).replace('.', ','));
      if (r.specs.patternRepeat) setRepeat(cmText(r.specs.patternRepeat.value));
      if (r.specs.match) setMatch(r.specs.match.value);
      setSpecOffset(r.specs.offset?.value ?? null);
      if (r.images[0]) await chooseBlob(r.images[0].blob, 'patroon van de pagina');
    } finally {
      setFetching(false);
    }
  };

  const chooseBlob = async (b: Blob, label: string) => {
    const s = await storeMaterialFile(b, label);
    setFile({ assetId: s.assetId, name: label, mimeType: s.mimeType, bytes: s.bytes });
    setSource(await assetPixels(s.assetId, 2048));
    setChoice('detected');
  };

  // Te grove afbeelding: minder dan 12 pixels per cm op ware grootte.
  const pxPerCm = cropped && texW > 0 ? cropped.width / (texW * 100) : null;

  const save = async (advanced: boolean) => {
    if (!draft) return;
    const now = new Date().toISOString();
    const m = { ...draft, id: createId('mat'), createdAt: now };
    const saved = await useMaterialStore.getState().save(m);
    useStatusStore.getState().setMessage(`“${saved.name}” staat in de materialenbibliotheek. Sleep het naar een wand of gebruik het penseel.`);
    close();
    if (advanced) useMaterialStore.getState().openEditor(saved);
  };

  const canNext = [!!source, missing.length === 0, !!cropped, !!draft][step];

  return (
    <Dialog
      title="Behang toevoegen"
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
          {step < 3 && (
            <button type="button" className="btn primary" disabled={!canNext} onClick={() => setStep(step + 1)}>
              Volgende
            </button>
          )}
          {step === 3 && (
            <>
              <button type="button" className="btn" disabled={!draft} onClick={() => void save(true)}>
                Opslaan en verder in de editor
              </button>
              <button type="button" className="btn primary" disabled={!draft} onClick={() => void save(false)}>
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
          <div className="wiz-step">
            <p>Plak een webshoplink, of upload de patroonafbeelding van de fabrikant of een rechte scan van het behang. Geen sfeerfoto: die is niet recht en niet op schaal.</p>
            <div className="field-row">
              <label>Webshoplink</label>
              <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" aria-label="Webshoplink van het behang" data-testid="wallpaper-link" />
              <button type="button" className="btn" disabled={!link.trim() || fetching} onClick={() => void fetchLink()} data-testid="wallpaper-fetch">
                {fetching ? <Loader2 size={14} className="spin" /> : <Globe size={14} />} Gegevens ophalen
              </button>
            </div>
            {fetched && (
              <div className="link-result" data-testid="wallpaper-link-result">
                <ul className="wiz-report">
                  {(['rollWidth', 'rollLength', 'patternRepeat', 'match', 'offset'] as const).map((k) => {
                    const f = fetched.specs[k];
                    const label = { rollWidth: 'Rolbreedte', rollLength: 'Rollengte', patternRepeat: 'Patroonrapport', match: 'Aansluiting', offset: 'Verspringing' }[k];
                    return <li key={k} className={f ? '' : 'warn'}>{label}: {f ? <>gevonden <span className="muted small">(“{f.evidence}”)</span></> : 'niet op de pagina; vul zelf in'}</li>;
                  })}
                  {fetched.notes.map((n) => <li key={n} className="warn">{n}</li>)}
                </ul>
                {fetched.images.length > 1 && (
                  <>
                    <p className="small">Welke afbeelding toont het motief recht van voren (de patroonafbeelding, geen sfeerfoto)?</p>
                    <div className="wiz-thumbs">
                      {fetched.images.map((im, i) => (
                        <button key={im.url} type="button" className="thumb-pick" onClick={() => void chooseBlob(im.blob, `afbeelding ${i + 1} van de pagina`)} aria-label={`Afbeelding ${i + 1} gebruiken`}>
                          <img src={URL.createObjectURL(im.blob)} alt="" />
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
            <label className="drop-zone">
              <ImagePlus size={22} />
              <span>{file ? file.name : 'Kies een afbeelding'}</span>
              <input type="file" accept={IMAGE_ACCEPT} hidden aria-label="Behangafbeelding kiezen" onChange={(e) => void choose(e.target.files?.[0])} />
            </label>
            {source && <Thumb p={source} label={`Origineel · ${source.width} × ${source.height} px`} />}
            <div className="field-row">
              <label>Naam</label>
              <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Naam van het behang" />
            </div>
          </div>
        )}
        {step === 1 && (
          <div className="wiz-step">
            <p>Neem de gegevens over van het etiket of de productpagina.</p>
            <div className="field-row">
              <label>Rolbreedte (cm)</label>
              <input inputMode="decimal" value={rollWidth} onChange={(e) => setRollWidth(e.target.value)} aria-label="Rolbreedte in cm" placeholder="bijv. 53" />
            </div>
            <div className="field-row">
              <label>Rollengte (m)</label>
              <input inputMode="decimal" value={rollLength} onChange={(e) => setRollLength(e.target.value)} aria-label="Rollengte in meter" placeholder="optioneel, bijv. 10,05" />
            </div>
            <div className="field-row">
              <label>Aansluiting</label>
              <select value={match} onChange={(e) => setMatch(e.target.value as WallpaperMatch)} aria-label="Aansluiting">
                <option value="straight">Rechte aansluiting</option>
                <option value="offset">Verspringende aansluiting (halve rapport)</option>
                <option value="free">Vrije aansluiting (geen rapport)</option>
              </select>
            </div>
            {match !== 'free' && (
              <div className="field-row">
                <label>Patroonrapport (cm)</label>
                <input inputMode="decimal" value={repeat} onChange={(e) => setRepeat(e.target.value)} aria-label="Patroonrapport in cm" placeholder="bijv. 64" />
              </div>
            )}
            <div className="field-row">
              <label>Herhalingen over de rol</label>
              <select value={perRoll} onChange={(e) => setPerRoll(Number(e.target.value))} aria-label="Hoe vaak herhaalt het patroon over de rolbreedte">
                <option value={1}>1 (patroon is rolbreed)</option>
                <option value={2}>2</option>
                <option value={3}>3</option>
                <option value={4}>4</option>
              </select>
            </div>
            {missing.length > 0 && <p className="warn-note small">Nog nodig: {missing.join(' en ')}. Zonder deze gegevens kan het behang niet op ware grootte worden getoond.</p>}
          </div>
        )}
        {step === 2 && (
          <div className="wiz-step wiz-cols">
            <div>
              <p>Welk deel van de afbeelding is precies één rapport?</p>
              {choices.map((c) => (
                <label key={c.id} className="check block">
                  <input type="radio" name="crop" checked={current.id === c.id} onChange={() => setChoice(c.id)} /> <strong>{c.label}</strong>
                  <span className="muted small"> {c.note}</span>
                </label>
              ))}
              <p className="muted small">Een andere uitsnede (scheef, perspectief, eigen kader) maak je na opslaan in de geavanceerde editor.</p>
              {distortion > 0.03 && (
                <p className="warn-note small">
                  Deze uitsnede heeft een andere verhouding dan het rapport ({formatNumber(texW * 100, 1)} × {formatNumber(texH * 100, 1)} cm): het beeld zou {Math.round(distortion * 100)}% worden uitgerekt. Controleer de uitsnede, de rolbreedte, het rapport en het aantal herhalingen over de rol.
                </p>
              )}
            </div>
            <Thumb p={source} nx={current.nx} ny={current.ny} label="Kader = uitsnede" />
          </div>
        )}
        {step === 3 && (
          <div className="wiz-step">
            {draft ? (
              <>
                <p>
                  Eén rapport = {formatNumber(texW * 100, 1)} × {formatNumber((draft.texture?.height ?? 0) * 100, 1)} cm · rol {formatNumber(RW * 100, 1)} cm · {match === 'straight' ? 'rechte aansluiting' : match === 'offset' ? 'verspringende aansluiting' : 'vrije aansluiting'}
                </p>
                {pxPerCm !== null && pxPerCm < 12 && (
                  <p className="warn-note small" data-testid="wallpaper-lowres">
                    De afbeelding is te grof voor ware grootte ({formatNumber(pxPerCm, 1)} pixels per cm; minimaal 12 aanbevolen). Het motief wordt niet met AI aangevuld: upload liever een scherpere patroonafbeelding van de fabrikant.
                  </p>
                )}
                {checks.map((c) => (
                  <p key={c} className="warn-note small">{c}</p>
                ))}
                <MaterialPreview material={draft} />
              </>
            ) : (
              <p className="muted">Uitsnede wordt opgeslagen…</p>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
