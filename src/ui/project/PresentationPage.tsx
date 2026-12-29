import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Download, FileText } from 'lucide-react';
import { safeFileName } from '../../persistence/fileExport';
import { useProjectStore } from '../../store/projectStore';
import { buildPresentation, SECTIONS, type PresentationOptions, type SectionId } from './presentationPdf';
import { defaultVariantId, PageHeader, VariantSelect } from './common';
import type { Orientation, PageFormat } from './pdfKit';
import { downloadBlob } from './pdfKit';

const KEY = (id: string) => `interior-studio-presentatie-${id}`;

/** Een complete interieurpresentatie als PDF, samengesteld uit het ontwerp. */
export function PresentationPage() {
  const project = useProjectStore((s) => s.project);
  const [variantId, setVariantId] = useState(() => defaultVariantId(project));
  const vid = project.variants.some((v) => v.id === variantId) ? variantId : project.activeVariantId;
  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem(KEY(project.id)) ?? 'null') as Partial<PresentationOptions> | null;
    } catch {
      return null;
    }
  })();
  const [order, setOrder] = useState<SectionId[]>(saved?.sections && saved.sections.length ? [...saved.sections, ...SECTIONS.map((s) => s.id).filter((id) => !saved.sections!.includes(id))] : SECTIONS.map((s) => s.id));
  const [on, setOn] = useState<Set<SectionId>>(new Set(saved?.sections ?? SECTIONS.map((s) => s.id).filter((id) => id !== 'links')));
  const [format, setFormat] = useState<PageFormat>(saved?.format ?? 'a4');
  const [orientation, setOrientation] = useState<Orientation>(saved?.orientation ?? 'landscape');
  const [title, setTitle] = useState(saved?.title ?? project.name);
  const [subtitle, setSubtitle] = useState(saved?.subtitle ?? '');
  const [author, setAuthor] = useState(saved?.author ?? '');
  const [intro, setIntro] = useState(saved?.intro ?? '');
  const [realistic3d, setRealistic3d] = useState(saved?.realistic3d ?? true);
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState<{ url: string; blob: Blob; name: string; skipped: string[] } | null>(null);
  const variant = project.variants.find((v) => v.id === vid)!;

  useEffect(() => () => {
    if (result) URL.revokeObjectURL(result.url);
  }, [result]);

  const sections = order.filter((id) => on.has(id));
  const move = (id: SectionId, dir: -1 | 1) =>
    setOrder((o) => {
      const i = o.indexOf(id);
      const j = i + dir;
      if (j < 0 || j >= o.length) return o;
      const n = [...o];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });

  const make = async () => {
    const opts: PresentationOptions = { variantId: vid, sections, format, orientation, title: title.trim() || project.name, subtitle: subtitle.trim(), author: author.trim(), intro, realistic3d };
    try {
      localStorage.setItem(KEY(project.id), JSON.stringify({ ...opts, variantId: undefined }));
    } catch {
      /* geen opslag */
    }
    setBusy('Voorbereiden…');
    try {
      const { blob, skipped } = await buildPresentation(useProjectStore.getState().project, opts, (msg) => setBusy(msg));
      if (result) URL.revokeObjectURL(result.url);
      setResult({ url: URL.createObjectURL(blob), blob, name: `${safeFileName(opts.title)} interieurplan ${safeFileName(variant.name)} ${format.toUpperCase()}.pdf`, skipped });
    } catch (e) {
      setBusy(`Mislukt: ${e instanceof Error ? e.message : 'onbekende fout'}`);
      return;
    }
    setBusy('');
  };

  return (
    <div className="pp">
      <PageHeader title="Interieurplan" subtitle="Een rustige, redactionele presentatie als PDF, volledig uit je ontwerp: plattegronden, renders, moodboards, materialen, kleuren, verlichting, maatwerk, producten, budget en boodschappenlijst.">
        <VariantSelect value={vid} onChange={setVariantId} />
        <button type="button" className="btn primary" onClick={() => void make()} disabled={!!busy || !sections.length} data-testid="make-pdf">
          <FileText size={13} /> {busy ? busy : 'PDF maken'}
        </button>
      </PageHeader>
      <div className="pres">
        <div className="pres-settings">
          <h3>Document</h3>
          <div className="field-row">
            <label>Titel</label>
            <input className="input text" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Titel" />
          </div>
          <div className="field-row">
            <label>Ondertitel</label>
            <input className="input text" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} placeholder={variant.name} aria-label="Ondertitel" />
          </div>
          <div className="field-row">
            <label>Ontwerp door</label>
            <input className="input text" value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="optioneel" aria-label="Ontwerper" />
          </div>
          <div className="field-row">
            <label>Formaat</label>
            <div className="pres-format">
            <div className="seg">
              {(['a4', 'a3'] as const).map((f) => (
                <button key={f} type="button" className={format === f ? 'on' : ''} onClick={() => setFormat(f)}>
                  {f.toUpperCase()}
                </button>
              ))}
            </div>
            <div className="seg">
              {(['landscape', 'portrait'] as const).map((o) => (
                <button key={o} type="button" className={orientation === o ? 'on' : ''} onClick={() => setOrientation(o)}>
                  {o === 'landscape' ? 'Liggend' : 'Staand'}
                </button>
              ))}
            </div>
            </div>
          </div>
          <label className="check">
            <input type="checkbox" checked={realistic3d} onChange={(e) => setRealistic3d(e.target.checked)} /> 3D-overzicht met realistisch licht
          </label>
          <h3>Inleiding</h3>
          <textarea className="pres-intro" value={intro} onChange={(e) => setIntro(e.target.value)} rows={6} placeholder="Beschrijf het concept: sfeer, uitgangspunten, kleuren en materialen. De notitie bij de variant komt er automatisch onder." aria-label="Inleiding" />
        </div>
        <div className="pres-sections">
          <h3>Onderdelen en volgorde</h3>
          <ol data-testid="pdf-sections">
            {order.map((id, i) => (
              <li key={id} className={on.has(id) ? '' : 'off'}>
                <label className="check">
                  <input type="checkbox" checked={on.has(id)} onChange={() => setOn((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])))} aria-label={SECTIONS.find((s) => s.id === id)!.label} /> {SECTIONS.find((s) => s.id === id)!.label}
                </label>
                <span className="spacer" />
                <button type="button" className="icon-btn" onClick={() => move(id, -1)} disabled={i === 0} aria-label="Omhoog">
                  <ArrowUp size={13} />
                </button>
                <button type="button" className="icon-btn" onClick={() => move(id, 1)} disabled={i === order.length - 1} aria-label="Omlaag">
                  <ArrowDown size={13} />
                </button>
              </li>
            ))}
          </ol>
          <p className="muted small">Alles komt uit het ontwerp van “{variant.name}”. Ontbrekende gegevens (zoals een onbekende prijs) staan er als “onbekend”; er wordt niets bedacht.</p>
        </div>
        <div className="pres-preview">
          {result ? (
            <>
              <iframe src={result.url} title="Voorbeeld interieurplan" />
              {result.skipped.length > 0 && <p className="muted small" data-testid="pdf-skipped">Overgeslagen omdat deze variant er nog niets voor heeft: {result.skipped.join(', ')}.</p>}
              <div className="mb-row">
                <button type="button" className="btn primary" onClick={() => downloadBlob(result.blob, result.name)} data-testid="download-pdf">
                  <Download size={13} /> Downloaden ({(result.blob.size / 1024 / 1024).toFixed(1).replace('.', ',')} MB)
                </button>
              </div>
            </>
          ) : (
            <div className="render-empty">{busy || 'Kies de onderdelen en klik op “PDF maken”.'}</div>
          )}
        </div>
      </div>
    </div>
  );
}
