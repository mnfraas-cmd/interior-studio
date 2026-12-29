import { useRef, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { createId } from '../core/ids';
import { parseLength, formatLength } from '../core/units';
import { pdfPageCount, readImage, renderPdfPage } from '../import/underlayImport';
import type { Underlay } from '../model/types';
import { storeAsset } from '../persistence/assetCache';
import { useStatusStore } from '../store/projectActions';
import { useProjectStore } from '../store/projectStore';
import { useActiveFloor } from '../store/selectors';
import { useUiStore } from '../store/uiStore';
import { getViewportApi } from '../viewport/viewportApi';
import { Dialog } from './Dialog';

export function UnderlayDialog() {
  const open = useUiStore((s) => s.dialog === 'underlay');
  const setDialog = useUiStore((s) => s.setDialog);
  const unit = useProjectStore((s) => s.project.settings.displayUnit);
  const floor = useActiveFloor();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState(1);
  const [page, setPage] = useState(1);
  const [width, setWidth] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;
  const isPdf = file?.type === 'application/pdf' || file?.name.toLowerCase().endsWith('.pdf');
  const close = () => {
    setDialog(null);
    setFile(null);
    setError(null);
    setWidth('');
  };

  const choose = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    setFile(f);
    setPage(1);
    if (f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')) {
      try {
        setPages(await pdfPageCount(f));
      } catch {
        setError('Deze PDF kon niet worden geopend.');
      }
    } else setPages(1);
  };

  const add = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const raster = isPdf ? await renderPdfPage(file, page) : await readImage(file);
      const project = useProjectStore.getState().project;
      const assetId = createId('asset');
      const name = file.name.replace(/\.[^.]+$/, '') + (isPdf && pages > 1 ? ` p${page}` : '');
      const stored = await storeAsset({ id: assetId, projectId: project.id, kind: 'underlay', mimeType: raster.mimeType, name, blob: raster.blob, createdAt: new Date().toISOString() });
      const realWidth = parseLength(width, unit) ?? 10;
      const underlay: Underlay = {
        id: createId('underlay'),
        floorId: floor.id,
        name,
        assetId,
        sourceKind: isPdf ? 'pdf' : 'image',
        pixelWidth: raster.width,
        pixelHeight: raster.height,
        position: { x: 0, z: 0 },
        rotation: 0,
        metersPerPixel: realWidth / raster.width,
        opacity: 0.6,
        locked: false,
        visible: true,
        calibrated: false,
      };
      useProjectStore.getState().addUnderlay(underlay, { id: assetId, kind: 'underlay', name, mimeType: raster.mimeType, bytes: raster.blob.size });
      useUiStore.getState().select(underlay.id);
      useStatusStore.getState().setMessage(
        stored.persisted
          ? 'Onderlegger toegevoegd. Kalibreer hem met twee punten voor de juiste schaal.'
          : 'Onderlegger toegevoegd, maar de lokale opslag is niet beschikbaar: exporteer het project om de afbeelding te bewaren.',
      );
      close();
      setTimeout(() => getViewportApi()?.fitToContent(), 150);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Toevoegen mislukt.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="Plattegrond als onderlegger"
      onClose={close}
      footer={
        <>
          <span />
          <div className="button-row">
            <button type="button" className="btn" onClick={close}>Annuleren</button>
            <button type="button" className="btn primary" disabled={!file || busy} onClick={() => void add()}>
              {busy ? 'Bezig…' : 'Toevoegen'}
            </button>
          </div>
        </>
      }
    >
      <div className="dropzone compact">
        <ImagePlus size={24} />
        <p>{file ? file.name : 'PDF, PNG of JPG. De afbeelding blijft lokaal in deze browser.'}</p>
        <button type="button" className="btn" onClick={() => input.current?.click()}>
          {file ? 'Ander bestand' : 'Bestand kiezen'}
        </button>
        <input ref={input} type="file" accept=".pdf,.png,.jpg,.jpeg,image/png,image/jpeg,application/pdf" hidden onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      {file && (
        <div style={{ padding: '10px 6px 0' }}>
          {isPdf && pages > 1 && (
            <div className="field-row">
              <label>Pagina</label>
              <select className="mini-select" value={page} onChange={(e) => setPage(Number(e.target.value))}>
                {Array.from({ length: pages }, (_, i) => (
                  <option key={i} value={i + 1}>Pagina {i + 1}</option>
                ))}
              </select>
            </div>
          )}
          <div className="field-row">
            <label>Breedte ongeveer</label>
            <div className="input-wrap">
              <input className="input" value={width} placeholder={formatLength(10, unit, false)} onChange={(e) => setWidth(e.target.value)} aria-label="Geschatte breedte van de afbeelding" />
              <span className="suffix">{unit}</span>
            </div>
          </div>
          <p className="muted small">Een schatting is genoeg. Daarna kalibreer je precies met twee punten waarvan je de afstand kent.</p>
        </div>
      )}
      {error && <div className="dialog-error">{error}</div>}
    </Dialog>
  );
}
