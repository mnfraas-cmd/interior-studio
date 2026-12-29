import { useEffect, useMemo, useRef, useState } from 'react';
import { FlipHorizontal2, FlipVertical2, RotateCcw, RotateCw, Ruler, Undo2 } from 'lucide-react';
import { processTexture, seamScore, type Pixels } from '../../core/textureProcess';
import { formatLength } from '../../core/units';
import { DEFAULT_EDITS, type TextureEdits } from '../../model/materials';
import { storeMaterialFile } from '../../store/materialStore';
import { useProjectStore } from '../../store/projectStore';
import { useTextureEditorStore } from '../../store/textureEditorStore';
import { Dialog } from '../Dialog';
import { IconButton } from '../IconButton';
import { LengthInput } from '../LengthInput';
import { assetPixels, canvasToBlob, pixelsToCanvas } from './imageUtils';

/**
 * Textuureditor: van een foto, staal of productafbeelding naar één herhaling op ware grootte.
 *
 * De originele afbeelding blijft altijd bewaard; de bewerkte textuur is een nieuw bestand.
 * Patroonmaten worden nooit geraden: zonder kalibratie of ingevulde maat blijft de maat leeg
 * en wordt de textuur in de werkruimte niet op schaal getoond.
 */

const PREVIEW_MAX = 640;

function Slider({ label, value, min, max, step, onChange, format }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; format: (v: number) => string }) {
  return (
    <label className="slider-row">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
      <span className="value">{format(value)}</span>
    </label>
  );
}

export function TextureEditorDialog() {
  const session = useTextureEditorStore((s) => s.session);
  const unit = useProjectStore((s) => s.project.settings.displayUnit);
  const [source, setSource] = useState<(Pixels & { image: HTMLImageElement }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [edits, setEdits] = useState<TextureEdits>(structuredClone(DEFAULT_EDITS));
  const [width, setWidth] = useState<number | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  const [calib, setCalib] = useState<{ points: [number, number][]; distance: number | null } | null>(null);
  const [markSeams, setMarkSeams] = useState(true);
  const [busy, setBusy] = useState(false);
  const dragging = useRef<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (!session) return;
    setSource(null);
    setError(null);
    setCalib(null);
    setEdits(structuredClone(session.initial?.edits ?? DEFAULT_EDITS));
    setWidth(session.initial?.width ?? null);
    setHeight(session.initial?.height ?? null);
    assetPixels(session.sourceAssetId, 2400)
      .then(setSource)
      .catch((e: Error) => setError(e.message));
  }, [session]);

  // Kleine voorvertoning voor directe feedback; de definitieve textuur wordt bij opslaan op volle grootte gemaakt.
  const small = useMemo(() => {
    if (!source) return null;
    const s = Math.min(1, 900 / Math.max(source.width, source.height));
    if (s === 1) return source;
    const c = document.createElement('canvas');
    c.width = Math.round(source.width * s);
    c.height = Math.round(source.height * s);
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(source.image, 0, 0, c.width, c.height);
    return { width: c.width, height: c.height, data: ctx.getImageData(0, 0, c.width, c.height).data };
  }, [source]);
  const preview = useMemo(() => (small ? processTexture(small, edits, PREVIEW_MAX) : null), [small, edits]);
  const previewUrl = useMemo(() => (preview ? pixelsToCanvas(preview).toDataURL('image/png') : null), [preview]);
  const seams = useMemo(() => (preview ? seamScore(preview) : null), [preview]);
  const sourceUrl = useMemo(() => (source ? source.image.src : null), [source]);

  if (!session) return null;
  const close = () => useTextureEditorStore.getState().close();
  const hints = session.hints ?? {};

  const setCorner = (i: number, e: React.PointerEvent) => {
    const rect = svgRef.current!.getBoundingClientRect();
    const u = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const v = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    setEdits((ed) => ({ ...ed, quad: ed.quad.map((p, j) => (j === i ? [u, v] : p)) as TextureEdits['quad'] }));
  };

  const aspect = preview ? preview.height / preview.width : 1;
  const calibrated = calib && calib.points.length === 2 && calib.distance && preview;

  const applyCalibration = (distance: number) => {
    if (!calib || calib.points.length !== 2 || !preview) return;
    const [a, b] = calib.points;
    const px = Math.hypot((a[0] - b[0]) * preview.width, (a[1] - b[1]) * preview.height);
    if (px < 2) return;
    const mpp = distance / px;
    setCalib({ ...calib, distance });
    setWidth(Math.round(preview.width * mpp * 10000) / 10000);
    setHeight(Math.round(preview.height * mpp * 10000) / 10000);
  };

  const save = async () => {
    if (!source) return;
    setBusy(true);
    try {
      const full = processTexture(source, edits, 2048);
      const blob = await canvasToBlob(pixelsToCanvas(full));
      const stored = await storeMaterialFile(blob, 'textuur');
      session.onDone({
        assetId: stored.assetId,
        sourceAssetId: session.sourceAssetId,
        width,
        height,
        edits,
        pixelWidth: full.width,
        pixelHeight: full.height,
      });
      close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const pct = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`;

  return (
    <Dialog
      title="Textuur bewerken"
      onClose={close}
      wide
      footer={
        <>
          <span className="muted small">
            {width && height ? `Eén herhaling = ${formatLength(width, unit)} × ${formatLength(height, unit)}` : 'Maat nog onbekend: de textuur wordt pas op schaal getoond als de maat bekend is.'} · De originele afbeelding blijft bewaard.
          </span>
          <div className="button-row">
            <button type="button" className="btn" onClick={close}>Annuleren</button>
            <button type="button" className="btn primary" disabled={!source || busy} onClick={() => void save()}>
              {busy ? 'Bezig…' : 'Textuur gebruiken'}
            </button>
          </div>
        </>
      }
    >
      {error && <p className="error-note">{error}</p>}
      {!source && !error && <p className="muted">Afbeelding laden…</p>}
      {source && sourceUrl && (
        <div className="texture-editor">
          <div className="te-col">
            <h4>1. Uitsnede en perspectief</h4>
            <p className="muted small">Sleep de vier hoeken naar de hoeken van één herhaling van het patroon (of van het staal). Schuine foto’s worden zo recht getrokken.</p>
            <div className="te-source">
              <img src={sourceUrl} alt="Bronafbeelding" draggable={false} />
              <svg
                ref={svgRef}
                viewBox="0 0 1 1"
                preserveAspectRatio="none"
                onPointerMove={(e) => dragging.current !== null && setCorner(dragging.current, e)}
                onPointerUp={() => (dragging.current = null)}
                onPointerLeave={() => (dragging.current = null)}
              >
                <polygon points={edits.quad.map((p) => p.join(',')).join(' ')} className="te-quad" vectorEffect="non-scaling-stroke" />
                {edits.quad.map(([u, v], i) => (
                  <circle
                    key={i}
                    cx={u}
                    cy={v}
                    r={0.018}
                    className="te-handle"
                    onPointerDown={(e) => {
                      (e.target as Element).setPointerCapture(e.pointerId);
                      dragging.current = i;
                    }}
                  />
                ))}
              </svg>
            </div>
            <div className="button-row left">
              <IconButton tip="Een kwartslag linksom" onClick={() => setEdits((e) => ({ ...e, rotation: (e.rotation + 3) % 4 }))}>
                <RotateCcw size={15} />
              </IconButton>
              <IconButton tip="Een kwartslag rechtsom" onClick={() => setEdits((e) => ({ ...e, rotation: (e.rotation + 1) % 4 }))}>
                <RotateCw size={15} />
              </IconButton>
              <IconButton tip="Horizontaal spiegelen" pressed={edits.flipX} onClick={() => setEdits((e) => ({ ...e, flipX: !e.flipX }))}>
                <FlipHorizontal2 size={15} />
              </IconButton>
              <IconButton tip="Verticaal spiegelen" pressed={edits.flipY} onClick={() => setEdits((e) => ({ ...e, flipY: !e.flipY }))}>
                <FlipVertical2 size={15} />
              </IconButton>
              <IconButton tip="Hele afbeelding gebruiken" onClick={() => setEdits((e) => ({ ...e, quad: structuredClone(DEFAULT_EDITS.quad) }))}>
                <Undo2 size={15} />
              </IconButton>
            </div>
            <h4>Kleur (voorzichtig)</h4>
            <Slider label="Helderheid" value={edits.brightness} min={-0.3} max={0.3} step={0.01} format={pct} onChange={(brightness) => setEdits((e) => ({ ...e, brightness }))} />
            <Slider label="Contrast" value={edits.contrast} min={-0.3} max={0.3} step={0.01} format={pct} onChange={(contrast) => setEdits((e) => ({ ...e, contrast }))} />
            <Slider label="Verzadiging" value={edits.saturation} min={-0.5} max={0.5} step={0.01} format={pct} onChange={(saturation) => setEdits((e) => ({ ...e, saturation }))} />
            <Slider label="Tint" value={edits.hue} min={-30} max={30} step={1} format={(v) => `${v > 0 ? '+' : ''}${v}°`} onChange={(hue) => setEdits((e) => ({ ...e, hue }))} />
          </div>

          <div className="te-col">
            <h4>2. Werkelijke maat van één herhaling</h4>
            <div className="te-result" onClick={(e) => {
              if (!calib || calib.points.length >= 2) return;
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              setCalib({ points: [...calib.points, [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]], distance: null });
            }}>
              {previewUrl && <img src={previewUrl} alt="Bewerkte textuur" draggable={false} style={{ aspectRatio: `${1 / aspect}` }} />}
              {calib && (
                <svg viewBox="0 0 1 1" preserveAspectRatio="none">
                  {calib.points.length === 2 && <line x1={calib.points[0][0]} y1={calib.points[0][1]} x2={calib.points[1][0]} y2={calib.points[1][1]} className="te-calib" vectorEffect="non-scaling-stroke" />}
                  {calib.points.map(([x, y], i) => (
                    <circle key={i} cx={x} cy={y} r={0.012} className="te-calib-point" />
                  ))}
                </svg>
              )}
            </div>
            <div className="field-row">
              <label>Kalibreren</label>
              <button type="button" className="btn small" onClick={() => setCalib({ points: [], distance: null })}>
                <Ruler size={13} /> {calib ? (calib.points.length < 2 ? `Klik punt ${calib.points.length + 1} van 2` : 'Opnieuw') : 'Bekende afstand meten'}
              </button>
            </div>
            {calib && calib.points.length === 2 && (
              <div className="field-row">
                <label>Afstand</label>
                <LengthInput ariaLabel="Werkelijke afstand tussen de twee punten" value={calib.distance} placeholder="bijv. 10 cm" min={0.001} max={20} onCommit={applyCalibration} />
              </div>
            )}
            <div className="field-row">
              <label>Breedte</label>
              <LengthInput ariaLabel="Textuurbreedte" value={width} placeholder="onbekend" min={0.001} max={20} onCommit={setWidth} />
            </div>
            <div className="field-row">
              <label>Hoogte</label>
              <LengthInput ariaLabel="Textuurhoogte" value={height} placeholder="onbekend" min={0.001} max={20} onCommit={setHeight} />
            </div>
            <div className="button-row left wrap">
              {width && !height && (
                <button type="button" className="btn small" onClick={() => setHeight(Math.round(width * aspect * 10000) / 10000)} data-tip="Neemt aan dat de uitsnede recht is getrokken (zelfde schaal horizontaal en verticaal)">
                  Hoogte uit verhouding
                </button>
              )}
              {height && !width && (
                <button type="button" className="btn small" onClick={() => setWidth(Math.round((height / aspect) * 10000) / 10000)}>
                  Breedte uit verhouding
                </button>
              )}
              {(hints.horizontalRepeat || hints.rollWidth) && (
                <button type="button" className="btn small" onClick={() => setWidth(hints.horizontalRepeat ?? hints.rollWidth ?? null)} data-tip="Alleen als je uitsnede precies één horizontale herhaling (of de hele baanbreedte) is">
                  Breedte = {hints.horizontalRepeat ? 'horizontale herhaling' : 'rolbreedte'} ({formatLength((hints.horizontalRepeat ?? hints.rollWidth)!, unit)})
                </button>
              )}
              {hints.patternRepeat && (
                <button type="button" className="btn small" onClick={() => setHeight(hints.patternRepeat!)} data-tip="Alleen als je uitsnede precies één verticaal rapport is">
                  Hoogte = rapport ({formatLength(hints.patternRepeat, unit)})
                </button>
              )}
            </div>
            {calibrated && <p className="muted small">Gekalibreerd op {formatLength(calib.distance!, unit)}.</p>}
          </div>

          <div className="te-col">
            <h4>3. Herhaling controleren</h4>
            <p className="muted small">Negen herhalingen naast en boven elkaar. Zichtbare randen of sprongen betekenen dat de uitsnede niet precies één herhaling is.</p>
            {previewUrl && (
              <div className={`te-tiles${markSeams ? ' marked' : ''}`} style={{ aspectRatio: `${1 / aspect}` }}>
                {Array.from({ length: 9 }, (_, i) => (
                  <img key={i} src={previewUrl} alt="" draggable={false} />
                ))}
              </div>
            )}
            <label className="check">
              <input type="checkbox" checked={markSeams} onChange={(e) => setMarkSeams(e.target.checked)} /> Naden markeren
            </label>
            {seams && (
              <p className="muted small">
                Kleurverschil over de naad: links-rechts {Math.round(seams.horizontal * 100)}%, boven-onder {Math.round(seams.vertical * 100)}% (binnen de afbeelding gemiddeld {Math.round(seams.baseline * 100)}%).
                {Math.max(seams.horizontal, seams.vertical) > seams.baseline * 2.5 + 0.03 ? ' De naad is waarschijnlijk zichtbaar.' : ' De naad valt waarschijnlijk weinig op.'}
              </p>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}
