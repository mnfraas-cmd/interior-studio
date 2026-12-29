import { useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, FileInput, Info } from 'lucide-react';
import { formatLength, formatNumber } from '../core/units';
import { distance } from '../core/vec';
import {
  analyzeFml,
  convertFml,
  defaultFmlOptions,
  FML_UNIT_FACTOR,
  parseFmlText,
  type FmlAnalysis,
  type FmlImportOptions,
  type FmlUnit,
} from '../import/fml';
import { createProject } from '../model/factory';
import type { OpeningElement, WallElement } from '../model/types';
import { openNewProject, useStatusStore } from '../store/projectActions';
import { useProjectStore } from '../store/projectStore';
import { useUiStore } from '../store/uiStore';
import { getViewportApi } from '../viewport/viewportApi';
import { Dialog } from './Dialog';

type Status = 'ok' | 'missing' | 'derived' | 'info';

function Item({ status, label, children }: { status: Status; label: string; children: ReactNode }) {
  const icon =
    status === 'ok' ? <CheckCircle2 size={14} className="ok" /> : status === 'missing' ? <AlertTriangle size={14} className="warn" /> : <Info size={14} className="info" />;
  return (
    <div className="report-row">
      {icon}
      <span className="report-label">{label}</span>
      <span className="report-value">{children}</span>
    </div>
  );
}

/** Getal in bestandseenheden als lengte in de interface-eenheid. */
function useFmt(unit: FmlUnit) {
  const display = useProjectStore((s) => s.project.settings.displayUnit);
  return (v: number) => formatLength(v * FML_UNIT_FACTOR[unit], display);
}

function FileUnitInput({ label, value, unit, onChange }: { label: string; value: number; unit: FmlUnit; onChange: (v: number) => void }) {
  return (
    <div className="field-row">
      <label>{label}</label>
      <div className="input-wrap">
        <input className="input" type="number" value={value} step="any" min={0} aria-label={label} onChange={(e) => onChange(Number(e.target.value))} />
        <span className="suffix">{unit}</span>
      </div>
    </div>
  );
}

export function FmlImportDialog() {
  const open = useUiStore((s) => s.dialog === 'fml');
  const setDialog = useUiStore((s) => s.setDialog);
  const fileInput = useRef<HTMLInputElement>(null);
  const [raw, setRaw] = useState<unknown>(null);
  const [fileName, setFileName] = useState('');
  const [analysis, setAnalysis] = useState<FmlAnalysis | null>(null);
  const [options, setOptions] = useState<FmlImportOptions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [target, setTarget] = useState<'new' | 'current'>('new');

  const preview = useMemo(() => {
    if (!raw || !options) return null;
    try {
      return convertFml(raw, options);
    } catch {
      return null;
    }
  }, [raw, options]);

  if (!open) return null;

  const close = () => {
    setDialog(null);
    setRaw(null);
    setAnalysis(null);
    setOptions(null);
    setError(null);
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const parsed = parseFmlText(await file.text());
      const a = analyzeFml(parsed);
      setRaw(parsed);
      setFileName(file.name);
      setAnalysis(a);
      setOptions(defaultFmlOptions(a));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Het bestand kon niet worden gelezen.');
    }
  };

  const doImport = async () => {
    if (!preview || !analysis) return;
    if (target === 'new') {
      const project = createProject(analysis.name);
      project.floors = preview.floors;
      project.elements = preview.elements;
      if (!(await openNewProject(project))) return;
    } else {
      useProjectStore.getState().commit('FML importeren', (draft) => {
        draft.floors.push(...preview.floors);
        draft.elements.push(...preview.elements);
      });
      useUiStore.getState().setActiveFloor(preview.floors[0].id);
    }
    useStatusStore.getState().setMessage(
      preview.warnings.length ? `Geïmporteerd met ${preview.warnings.length} opmerking(en). Zie het importoverzicht.` : `“${analysis.name}” is geïmporteerd.`,
    );
    close();
    setTimeout(() => getViewportApi()?.fitToContent(), 150);
  };

  const set = (patch: Partial<FmlImportOptions>) => setOptions((o) => (o ? { ...o, ...patch } : o));

  return (
    <Dialog
      title="Floorplanner-bestand importeren"
      onClose={close}
      wide
      footer={
        analysis ? (
          <>
            <div className="segmented" role="group" aria-label="Importeren als">
              <button type="button" aria-pressed={target === 'new'} onClick={() => setTarget('new')}>Nieuw project</button>
              <button type="button" aria-pressed={target === 'current'} onClick={() => setTarget('current')}>Toevoegen aan huidig</button>
            </div>
            <div className="button-row">
              <button type="button" className="btn" onClick={close}>Annuleren</button>
              <button type="button" className="btn primary" disabled={!preview || preview.floors.length === 0} onClick={() => void doImport()}>
                Importeren
              </button>
            </div>
          </>
        ) : undefined
      }
    >
      {!analysis && (
        <div className="dropzone">
          <FileInput size={28} />
          <p>Kies een .fml-bestand uit Floorplanner. Je ziet eerst een overzicht van wat er in het bestand staat. Er wordt nog niets veranderd.</p>
          <button type="button" className="btn primary" onClick={() => fileInput.current?.click()}>
            Bestand kiezen
          </button>
          {error && <div className="dialog-error">{error}</div>}
        </div>
      )}
      <input ref={fileInput} type="file" accept=".fml,application/json" hidden onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
      {analysis && options && <Report analysis={analysis} options={options} fileName={fileName} set={set} preview={preview} />}
    </Dialog>
  );
}

function Report({
  analysis,
  options,
  fileName,
  set,
  preview,
}: {
  analysis: FmlAnalysis;
  options: FmlImportOptions;
  fileName: string;
  set: (p: Partial<FmlImportOptions>) => void;
  preview: ReturnType<typeof convertFml> | null;
}) {
  const f = useFmt(options.unit);
  const display = useProjectStore((s) => s.project.settings.displayUnit);
  const k = FML_UNIT_FACTOR[options.unit];

  return (
    <div className="report">
      <p className="muted" style={{ marginTop: 0 }}>
        <strong>{analysis.name}</strong> · {fileName}
      </p>

      <h4>Eenheid</h4>
      <div className="field-row">
        <label>Maten in bestand</label>
        <select className="mini-select" value={options.unit} onChange={(e) => set({ unit: e.target.value as FmlUnit })}>
          <option value="cm">centimeter</option>
          <option value="mm">millimeter</option>
          <option value="m">meter</option>
        </select>
      </div>
      <ul className="evidence">
        {analysis.unitEvidence.map((e) => (
          <li key={e}>{e}</li>
        ))}
      </ul>

      {analysis.floors.map((floor) => {
        const missing = floor.missingHeight > 0 || floor.missingThickness > 0 || floor.openingsMissingHeight > 0;
        const rooms = floor.detectedRooms;
        return (
          <div key={floor.index} className="report-floor">
            <h4>
              <label className="check">
                <input
                  type="checkbox"
                  checked={options.floorIndices.includes(floor.index)}
                  onChange={(e) =>
                    set({ floorIndices: e.target.checked ? [...options.floorIndices, floor.index] : options.floorIndices.filter((i) => i !== floor.index) })
                  }
                />
                {floor.name}
              </label>
            </h4>
            <Item status={floor.height !== null ? 'ok' : 'missing'} label="Verdiepingshoogte">
              {floor.height !== null ? f(floor.height) : `Ontbreekt, gebruikt ${f(options.fallbackWallHeight)}`}
            </Item>
            <Item status="ok" label="Muren">
              {floor.wallCount} ({floor.exteriorWalls} buiten, {floor.interiorWalls} binnen) · totaal {f(floor.totalWallLength)}
            </Item>
            <Item status={floor.missingThickness ? 'missing' : 'ok'} label="Wanddiktes">
              {floor.thicknesses.map((t) => formatLength(t * k, display, false)).join(', ')} {display}
              {floor.missingThickness > 0 && ` · ${floor.missingThickness} ontbreken`}
            </Item>
            <Item status={floor.missingHeight ? 'missing' : 'ok'} label="Wandhoogtes">
              {floor.heights.map((h) => f(h)).join(', ') || 'geen'}
              {floor.slopedWalls > 0 && ` · ${floor.slopedWalls} schuin aflopend (hoogste hoogte gebruikt)`}
            </Item>
            <Item status="ok" label="Ramen en deuren">
              {floor.openings.door ?? 0} deuren, {floor.openings.window ?? 0} ramen, {floor.openings.opening ?? 0} doorgangen
              {floor.unknownOpeningTypes.length > 0 && ` · onbekend: ${floor.unknownOpeningTypes.join(', ')}`}
            </Item>
            <Item status="info" label="Draairichting deuren">Overgenomen uit de spiegelvlaggen; per deur om te draaien</Item>
            <Item status={floor.areasInFile ? 'ok' : 'derived'} label="Ruimtes">
              {floor.areasInFile
                ? `${floor.areasInFile} in het bestand`
                : `Niet als vlakken opgeslagen. ${rooms.length} gesloten ruimtes afgeleid uit de muren, namen uit ${floor.labels.length} labels.`}
            </Item>
            {!floor.areasInFile && rooms.length > 0 && (
              <table className="report-table">
                <thead>
                  <tr>
                    <th>Ruimte</th>
                    <th>Netto vloer</th>
                    <th>Hart-op-hart</th>
                  </tr>
                </thead>
                <tbody>
                  {rooms.map((r, i) => (
                    <tr key={i}>
                      <td>{r.names.join(' / ') || `Ruimte ${i + 1} (geen label)`}</td>
                      <td>{formatNumber(r.areaFloor * k * k, 2)} m²</td>
                      <td>{formatNumber(r.areaCenterline * k * k, 2)} m²</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <Item status={floor.itemsInFile ? 'missing' : 'info'} label="Objecten">
              {floor.itemsInFile ? `${floor.itemsInFile} gevonden; dit formaat wordt nog niet ondersteund` : 'Geen in het bestand'}
            </Item>
            <Item status="info" label="Overig">
              {floor.linesInFile} hulplijnen · {floor.dimensionsInFile} maatlijnen · {floor.surfacesInFile} oppervlakken
              {floor.offCenterWalls > 0 && ` · ${floor.offCenterWalls} muren niet op hartlijn`}
              {floor.raisedWalls > 0 && ` · ${floor.raisedWalls} verhoogde muren (verhoging genegeerd)`}
            </Item>

            {missing && (
              <div className="confirm-box">
                <strong>Ontbrekende maten aanvullen</strong>
                {(floor.missingHeight > 0 || floor.height === null) && (
                  <FileUnitInput label="Wandhoogte" value={options.fallbackWallHeight} unit={options.unit} onChange={(v) => set({ fallbackWallHeight: v })} />
                )}
                {floor.missingThickness > 0 && (
                  <FileUnitInput label="Wanddikte" value={options.fallbackWallThickness} unit={options.unit} onChange={(v) => set({ fallbackWallThickness: v })} />
                )}
                {floor.openingsMissingHeight > 0 && (
                  <>
                    <FileUnitInput label="Deurhoogte" value={options.fallbackDoorHeight} unit={options.unit} onChange={(v) => set({ fallbackDoorHeight: v })} />
                    <FileUnitInput label="Raamhoogte" value={options.fallbackWindowHeight} unit={options.unit} onChange={(v) => set({ fallbackWindowHeight: v })} />
                  </>
                )}
                {floor.openingsMissingSill > 0 && (
                  <FileUnitInput label="Borstwering" value={options.fallbackWindowSill} unit={options.unit} onChange={(v) => set({ fallbackWindowSill: v })} />
                )}
              </div>
            )}
          </div>
        );
      })}

      <h4>Opties</h4>
      <label className="check">
        <input type="checkbox" checked={options.createRooms} onChange={(e) => set({ createRooms: e.target.checked })} />
        Vloeren maken voor de afgeleide ruimtes
      </label>
      <label className="check">
        <input type="checkbox" checked={options.useLabelsAsNames} onChange={(e) => set({ useLabelsAsNames: e.target.checked })} />
        Labels gebruiken als ruimtenamen
      </label>
      <label className="check">
        <input type="checkbox" checked={options.importGuides} onChange={(e) => set({ importGuides: e.target.checked })} />
        Hulplijnen importeren
      </label>

      {preview && <ReferenceCheck preview={preview} raw={analysis} unit={options.unit} />}
      {preview && preview.warnings.length > 0 && (
        <>
          <h4>Opmerkingen</h4>
          <ul className="evidence warn">
            {preview.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** Controle: referentiematen uit het bestand naast de maten na import. */
function ReferenceCheck({ preview, raw, unit }: { preview: ReturnType<typeof convertFml>; raw: FmlAnalysis; unit: FmlUnit }) {
  const display = useProjectStore((s) => s.project.settings.displayUnit);
  const k = FML_UNIT_FACTOR[unit];
  const floor = raw.floors.find((f) => f.bbox);
  const walls = preview.elements.filter((e): e is WallElement => e.type === 'wall');
  const openings = preview.elements.filter((e): e is OpeningElement => e.type === 'opening');
  if (!floor?.bbox || walls.length === 0) return null;

  const xs = walls.flatMap((w) => [w.a.x, w.b.x]);
  const zs = walls.flatMap((w) => [w.a.z, w.b.z]);
  const longestIndex = floor.wallLengths.reduce((best, len, i, all) => (len > all[best] ? i : best), 0);
  const longest = walls.find((w) => w.name === `Muur ${longestIndex + 1}`) ?? walls[longestIndex];
  const widestWindow = openings.filter((o) => o.kind === 'window').sort((a, b) => b.width - a.width)[0];
  const rows: [string, number, number][] = [
    ['Breedte hart-op-hart', (floor.bbox.maxX - floor.bbox.minX) * k, Math.max(...xs) - Math.min(...xs)],
    ['Diepte hart-op-hart', (floor.bbox.maxY - floor.bbox.minY) * k, Math.max(...zs) - Math.min(...zs)],
    ['Totale muurlengte', floor.totalWallLength * k, walls.reduce((s, w) => s + distance(w.a, w.b), 0)],
    [`Langste muur (${longest.name})`, floor.wallLengths[longestIndex] * k, distance(longest.a, longest.b)],
  ];
  if (widestWindow && floor.maxWindowWidth) rows.push(['Breedste raam', floor.maxWindowWidth * k, widestWindow.width]);

  return (
    <>
      <h4>Controle referentiematen</h4>
      <table className="report-table">
        <thead>
          <tr>
            <th>Maat</th>
            <th>Bestand</th>
            <th>Na import</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, a, b]) => (
            <tr key={label}>
              <td>{label}</td>
              <td>{formatLength(a, display)}</td>
              <td>{formatLength(b, display)}</td>
              <td>{Math.abs(a - b) < 0.0005 ? <CheckCircle2 size={14} className="ok" /> : <AlertTriangle size={14} className="warn" />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
