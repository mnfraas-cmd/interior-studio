import { MODEL_ACCEPT } from '../../model/product';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Box, FileBox, RotateCcw, RotateCw, Shapes, Sparkles } from 'lucide-react';
import * as THREE from 'three';
import { formatLength, formatNumber } from '../../core/units';
import {
  guessUnit,
  loadModelFiles,
  MODEL_UNIT_FACTOR,
  prepareModel,
  preparedSize,
  rawSize,
  uniformScaleFor,
  type InputFile,
  type LoadedModel,
  type ModelUnit,
} from '../../import/modelImport';
import { imageTo3DProviders } from '../../import/imageTo3d';
import { defaultParams, shapeDef, SHAPES, slotsFor, suggestedShape, type ParamValue } from '../../model/parametric';
import { MODEL_SOURCE_LABELS, type FileModel, type ModelSource, type Product } from '../../model/product';
import { emptyFinish } from '../../model/types';
import { storeLibraryFile } from '../../store/libraryStore';
import { useProjectStore } from '../../store/projectStore';
import { loadFileModelTemplate } from '../../viewport/modelCache';
import { buildParametric } from '../../viewport/parametricBuilder';
import { LengthInput } from '../LengthInput';
import { ModelPreview } from './ModelPreview';

type Vec3 = [number, number, number];
const QUARTER = Math.PI / 2;

/** Huidig model van het product (bestaand bestand of basisvorm), voor de voorvertoning. */
function useCurrentModelObject(product: Product): THREE.Object3D | null {
  const [fileObject, setFileObject] = useState<THREE.Object3D | null>(null);
  const model = product.model;
  useEffect(() => {
    setFileObject(null);
    if (model?.kind !== 'file') return;
    let cancelled = false;
    void loadFileModelTemplate(model).then((o) => !cancelled && setFileObject(o)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [model]);
  return useMemo(() => {
    if (model?.kind === 'parametric') {
      const dims = shapeDef(model.shape).defaults;
      return buildParametric(model.shape, model.params, { width: product.width ?? dims.width, depth: product.depth ?? dims.depth, height: product.height ?? dims.height }, Object.fromEntries(product.slots.map((s) => [s.id, s.color])));
    }
    return fileObject;
  }, [model, fileObject, product.width, product.depth, product.height, product.slots]);
}

function SourceSelect({ value, options, onChange }: { value: ModelSource; options: ModelSource[]; onChange: (s: ModelSource) => void }) {
  return (
    <div className="source-options">
      {options.map((s) => (
        <label key={s} className={`source-option${value === s ? ' on' : ''}`}>
          <input type="radio" checked={value === s} onChange={() => onChange(s)} />
          <span>
            <strong>{MODEL_SOURCE_LABELS[s].label}</strong>
            <span className="muted">{MODEL_SOURCE_LABELS[s].note}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

/** Importvoorvertoning: ronddraaien, maten controleren, schaal en oriëntatie corrigeren. */
function FileImport({ product, onApply, onCancel }: { product: Product; onApply: (p: Partial<Product>) => void; onCancel: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const unitDisplay = useProjectStore((s) => s.project.settings.displayUnit);
  const [files, setFiles] = useState<InputFile[]>([]);
  const [loaded, setLoaded] = useState<LoadedModel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [unit, setUnit] = useState<ModelUnit>('m');
  const [unitReason, setUnitReason] = useState('');
  const [rotation, setRotation] = useState<Vec3>([0, 0, 0]);
  const [factor, setFactor] = useState(1);
  const [free, setFree] = useState(false);
  const [freeScale, setFreeScale] = useState<Vec3>([1, 1, 1]);
  const [alignToFloor, setAlignToFloor] = useState(true);
  const [source, setSource] = useState<ModelSource>('original');

  const addInput = useRef<HTMLInputElement>(null);
  const choose = async (list: FileList | null, append = false) => {
    if (!list || list.length === 0) return;
    setError(null);
    setBusy(true);
    try {
      const fresh = Array.from(list).map((f) => ({ name: f.name, blob: f as Blob }));
      // Toevoegen: ontbrekende texturen of .bin bij de eerdere selectie voegen.
      const inputs = append ? [...files.filter((f) => !fresh.some((n) => n.name.toLowerCase() === f.name.toLowerCase())), ...fresh] : fresh;
      const result = await loadModelFiles(inputs);
      const size = rawSize(result.object);
      const guess = guessUnit(result.format, size);
      setFiles(inputs);
      setLoaded(result);
      setUnit(guess.unit);
      setUnitReason(guess.reason);
      setRotation([0, 0, 0]);
      setFactor(1);
      setFree(false);
      setFreeScale([1, 1, 1]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Het model kon niet worden geladen.');
    } finally {
      setBusy(false);
    }
  };

  const transform = useMemo(() => {
    const u = MODEL_UNIT_FACTOR[unit] * factor;
    const scale: Vec3 = free ? [u * freeScale[0], u * freeScale[1], u * freeScale[2]] : [u, u, u];
    return { rotation, scale, alignToFloor };
  }, [unit, factor, free, freeScale, rotation, alignToFloor]);

  const preview = useMemo(() => (loaded ? prepareModel(loaded.object, transform) : null), [loaded, transform]);
  const size = useMemo(() => (loaded ? preparedSize(loaded.object, transform) : null), [loaded, transform]);

  const rotate = (axis: 0 | 1 | 2, dir: 1 | -1) => setRotation((r) => r.map((v, i) => (i === axis ? v + dir * QUARTER : v)) as Vec3);

  /** Proportioneel schalen zodat één maat gelijk wordt aan de productmaat. */
  const matchAxis = (axis: 'width' | 'depth' | 'height') => {
    const target = product[axis];
    if (!loaded || !target) return;
    const k = uniformScaleFor(loaded.object, rotation, axis, target);
    setFactor(k / MODEL_UNIT_FACTOR[unit]);
    setFree(false);
  };

  const mismatch = size && product.width && product.depth && product.height
    ? (['width', 'depth', 'height'] as const).filter((k) => Math.abs(size[k] - product[k]!) / product[k]! > 0.03)
    : [];

  const apply = async () => {
    if (!loaded || !size) return;
    setBusy(true);
    try {
      const stored = await Promise.all(files.map(async (f) => ({ name: f.name, ...(await storeLibraryFile(f.blob, f.name, 'model')) })));
      const main = stored.find((s) => s.name === loaded.mainName)!;
      const model: FileModel = {
        kind: 'file',
        format: loaded.format,
        mainFile: { assetId: main.assetId, name: main.name, mimeType: main.mimeType, bytes: main.bytes },
        files: stored.map((s) => ({ assetId: s.assetId, name: s.name, mimeType: s.mimeType, bytes: s.bytes })),
        transform,
        materialNames: loaded.materials.map((m) => m.name),
      };
      const round = (v: number) => Math.round(v * 10000) / 10000;
      onApply({
        model,
        modelSource: source,
        // Het model is na controle van schaal en oriëntatie de maatgevende vorm.
        width: round(size.width),
        depth: round(size.depth),
        height: round(size.height),
        slots: loaded.materials.map((m) => ({ id: m.name, name: m.name, color: m.color, finish: emptyFinish() })),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Opslaan van het model mislukt.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="model-import">
      {!loaded && (
        <div className="dropzone compact">
          <FileBox size={24} />
          <p>Kies een GLB-bestand, of een glTF of OBJ samen met alle bijbehorende bestanden (.bin, .mtl en texturen). Selecteer ze tegelijk.</p>
          <button type="button" className="btn primary" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? 'Laden…' : 'Bestanden kiezen'}
          </button>
          <input ref={input} type="file" multiple hidden accept={MODEL_ACCEPT} onChange={(e) => { void choose(e.target.files); e.target.value = ''; }} />
        </div>
      )}
      {error && <div className="dialog-error">{error}</div>}
      {loaded && size && (
        <div className="import-grid">
          <ModelPreview object={preview} />
          <div className="import-controls">
            <div className="field-row">
              <label>Bestanden</label>
              <span className="readonly-value small">{files.map((f) => f.name).join(', ')}</span>
            </div>
            <ImportReport loaded={loaded} size={size} unit={unitDisplay} scale={transform.scale} rotation={rotation} />
            <div className="button-row left">
              <button type="button" className="btn small" onClick={() => addInput.current?.click()} data-tip="Voeg ontbrekende texturen, .bin- of .mtl-bestanden toe aan deze selectie">
                Bestanden toevoegen
              </button>
              <input ref={addInput} type="file" multiple hidden accept={MODEL_ACCEPT} onChange={(e) => { void choose(e.target.files, true); e.target.value = ''; }} />
            </div>

            <h4>Eenheid en schaal</h4>
            <div className="field-row">
              <label>Eenheid model</label>
              <select className="mini-select" value={unit} onChange={(e) => { setUnit(e.target.value as ModelUnit); setFactor(1); }}>
                <option value="m">meter</option>
                <option value="cm">centimeter</option>
                <option value="mm">millimeter</option>
                <option value="inch">inch</option>
              </select>
            </div>
            <p className="muted small">{unitReason}</p>
            {product.width && product.depth && product.height ? (
              <div className="button-row">
                <span className="muted small">Proportioneel schalen naar productmaat:</span>
                <button type="button" className="btn small" onClick={() => matchAxis('width')}>Breedte</button>
                <button type="button" className="btn small" onClick={() => matchAxis('depth')}>Diepte</button>
                <button type="button" className="btn small" onClick={() => matchAxis('height')}>Hoogte</button>
              </div>
            ) : (
              <p className="muted small">Vul eerst de productmaten in om het model daar proportioneel op te schalen.</p>
            )}
            <div className="field-row">
              <label>Extra schaal</label>
              <div className="input-wrap">
                <input className="input" type="number" step="0.01" min="0.001" value={Number(factor.toFixed(5))} onChange={(e) => setFactor(Math.max(0.0001, Number(e.target.value) || 1))} aria-label="Schaalfactor" />
                <span className="suffix">×</span>
              </div>
            </div>
            <label className="check">
              <input type="checkbox" checked={free} onChange={(e) => setFree(e.target.checked)} />
              Niet-proportioneel schalen (vervormt het model)
            </label>
            {free && (
              <div className="field-pair three">
                {(['X', 'Y', 'Z'] as const).map((axis, i) => (
                  <div className="axis" key={axis}>
                    <span>{axis}</span>
                    <input className="input" type="number" step="0.01" min="0.01" value={freeScale[i]} onChange={(e) => setFreeScale((s) => s.map((v, j) => (j === i ? Math.max(0.01, Number(e.target.value) || 1) : v)) as Vec3)} aria-label={`Schaal ${axis}`} />
                  </div>
                ))}
              </div>
            )}

            <h4>Oriëntatie</h4>
            <div className="rotate-grid">
              {(['X', 'Y', 'Z'] as const).map((axis, i) => (
                <div key={axis} className="rotate-row">
                  <span>Om {axis}-as</span>
                  <button type="button" className="icon-btn" aria-label={`Draai -90° om ${axis}`} data-tip="−90°" onClick={() => rotate(i as 0 | 1 | 2, -1)}><RotateCcw size={14} /></button>
                  <button type="button" className="icon-btn" aria-label={`Draai +90° om ${axis}`} data-tip="+90°" onClick={() => rotate(i as 0 | 1 | 2, 1)}><RotateCw size={14} /></button>
                  <span className="readonly-value small">{formatNumber((rotation[i] * 180) / Math.PI, 0)}°</span>
                </div>
              ))}
            </div>
            <p className="muted small">Draai tot het model rechtop staat met de voorkant naar je toe (naar +Z).</p>
            <label className="check">
              <input type="checkbox" checked={alignToFloor} onChange={(e) => setAlignToFloor(e.target.checked)} />
              Onderkant op vloerniveau en midden centreren
            </label>

            <h4>Resultaat</h4>
            <table className="report-table">
              <thead><tr><th /><th>Model</th><th>Product</th></tr></thead>
              <tbody>
                {(['width', 'depth', 'height'] as const).map((k) => (
                  <tr key={k}>
                    <td>{k === 'width' ? 'Breedte' : k === 'depth' ? 'Diepte' : 'Hoogte'}</td>
                    <td>{formatLength(size[k], unitDisplay)}</td>
                    <td>{product[k] ? formatLength(product[k]!, unitDisplay) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {mismatch.length > 0 && (
              <div className="warn-box"><AlertTriangle size={14} /> Het model wijkt meer dan 3% af van de ingevulde productmaten. Bij gebruiken worden de productmaten die van het model.</div>
            )}

            <h4>Herkomst</h4>
            <SourceSelect value={source} options={['original', 'manual']} onChange={setSource} />
            <div className="button-row">
              <button type="button" className="btn" onClick={onCancel}>Annuleren</button>
              <button type="button" className="btn primary" disabled={busy} onClick={() => void apply()}>Model gebruiken</button>
            </div>
          </div>
        </div>
      )}
      {!loaded && (
        <div className="button-row">
          <button type="button" className="btn" onClick={onCancel}>Annuleren</button>
        </div>
      )}
    </div>
  );
}

/** Vereenvoudigd model met parametrische vormen. */
function ParametricEditor({ product, onChange }: { product: Product; onChange: (p: Partial<Product>) => void }) {
  if (product.model?.kind !== 'parametric') return null;
  const model = product.model;
  const def = shapeDef(model.shape);
  const setParam = (key: string, value: ParamValue) => onChange({ model: { ...model, params: { ...model.params, [key]: value } } });

  return (
    <div className="param-editor">
      <div className="field-row">
        <label>Basisvorm</label>
        <select
          className="mini-select"
          value={model.shape}
          onChange={(e) => {
            const shape = e.target.value as typeof model.shape;
            onChange({ model: { kind: 'parametric', shape, params: defaultParams(shape) }, slots: slotsFor(shape) });
          }}
        >
          {SHAPES.map((s) => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>
      </div>
      {def.params.map((p) => (
        <div className="field-row" key={p.key}>
          <label>{p.label}</label>
          {p.type === 'length' && <LengthInput ariaLabel={p.label} value={(model.params[p.key] as number) ?? (p.default as number)} min={p.min} max={p.max} onCommit={(v) => setParam(p.key, v)} />}
          {p.type === 'count' && (
            <input className="input" type="number" min={p.min} max={p.max} step={1} value={(model.params[p.key] as number) ?? (p.default as number)} onChange={(e) => setParam(p.key, Math.min(p.max ?? 99, Math.max(p.min ?? 0, Math.round(Number(e.target.value) || 0))))} aria-label={p.label} />
          )}
          {p.type === 'select' && (
            <select className="mini-select" value={String(model.params[p.key] ?? p.default)} onChange={(e) => setParam(p.key, e.target.value)}>
              {p.options!.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          )}
          {p.type === 'bool' && <input type="checkbox" checked={Boolean(model.params[p.key] ?? p.default)} onChange={(e) => setParam(p.key, e.target.checked)} />}
        </div>
      ))}
      <h4>Kleuren per onderdeel</h4>
      {product.slots.map((s, i) => (
        <div className="field-row" key={s.id}>
          <label>{s.name}</label>
          <input type="color" className="color-input" value={s.color} onChange={(e) => onChange({ slots: product.slots.map((x, j) => (j === i ? { ...x, color: e.target.value } : x)) })} aria-label={`Kleur ${s.name}`} />
        </div>
      ))}
      <h4>Herkomst</h4>
      <SourceSelect value={product.modelSource} options={['simplified', 'manual']} onChange={(s) => onChange({ modelSource: s })} />
    </div>
  );
}

export function ModelSection({ product, onChange, startWithImport }: { product: Product; onChange: (p: Partial<Product>) => void; startWithImport?: boolean }) {
  const [importing, setImporting] = useState(!!startWithImport);
  const current = useCurrentModelObject(product);
  const providers = imageTo3DProviders();

  if (importing) {
    return (
      <FileImport
        product={product}
        onCancel={() => setImporting(false)}
        onApply={(p) => {
          onChange(p);
          setImporting(false);
        }}
      />
    );
  }

  return (
    <div className="model-section">
      <div className="import-grid">
        <div>
          <ModelPreview object={current} height={260} />
          <p className="model-caption">
            <strong>{MODEL_SOURCE_LABELS[product.modelSource].label}</strong> · {MODEL_SOURCE_LABELS[product.modelSource].note}
          </p>
        </div>
        <div>
          <div className="choices compact">
            <button type="button" className="choice" onClick={() => setImporting(true)}>
              <span className="choice-icon"><FileBox size={18} /></span>
              <span><strong>3D-model importeren</strong><span className="muted">GLB, glTF of OBJ, met controle van schaal en oriëntatie</span></span>
            </button>
            <button
              type="button"
              className="choice"
              onClick={() => {
                const shape = suggestedShape(product.category);
                const d = shapeDef(shape).defaults;
                onChange({
                  model: { kind: 'parametric', shape, params: defaultParams(shape) },
                  modelSource: product.category === 'custom' ? 'manual' : 'simplified',
                  slots: slotsFor(shape),
                  width: product.width ?? d.width,
                  depth: product.depth ?? d.depth,
                  height: product.height ?? d.height,
                });
              }}
            >
              <span className="choice-icon"><Shapes size={18} /></span>
              <span><strong>Vereenvoudigd model maken</strong><span className="muted">Basisvorm op basis van de echte maten; geen exacte reconstructie</span></span>
            </button>
            <button type="button" className="choice" disabled data-tip={providers.length ? '' : 'Voorbereid, maar er is nog geen dienst gekoppeld'}>
              <span className="choice-icon"><Sparkles size={18} /></span>
              <span><strong>Genereren uit foto’s</strong><span className="muted">Volgt later (image-to-3D); nu niet beschikbaar</span></span>
            </button>
            {product.model && (
              <button type="button" className="choice" onClick={() => onChange({ model: null, modelSource: 'none', slots: [{ id: 'body', name: 'Geheel', color: '#d9d1c4', finish: emptyFinish() }] })}>
                <span className="choice-icon"><Box size={18} /></span>
                <span><strong>Model verwijderen</strong><span className="muted">Product wordt als blok met de buitenmaten getoond</span></span>
              </button>
            )}
          </div>
        </div>
      </div>
      <ParametricEditor product={product} onChange={onChange} />
    </div>
  );
}

/**
 * Importoverzicht: wat er echt is geladen. Een import met ontbrekende of mislukte texturen
 * wordt nooit als volledig geslaagd getoond.
 */
function ImportReport({ loaded, size, unit, scale, rotation }: { loaded: LoadedModel; size: { width: number; depth: number; height: number }; unit: 'mm' | 'cm' | 'm'; scale: Vec3; rotation: Vec3 }) {
  const d = loaded.diagnostics;
  const problems = d.texturesFailed + loaded.missingFiles.length + loaded.externalFiles.length;
  const status = problems > 0 ? 'Deels geladen' : loaded.warnings.length || d.unsupported.length ? 'Geladen met opmerkingen' : 'Volledig geladen';
  return (
    <div className={`import-report ${problems ? 'bad' : loaded.warnings.length ? 'warn' : 'good'}`}>
      <div className="import-status">
        {problems ? <AlertTriangle size={15} /> : <Box size={15} />}
        <strong>{status}</strong>
        <span className="muted small">{loaded.mainName} · {loaded.format.toUpperCase()}{d.compression.length ? ` · ${d.compression.join(', ')}` : ''}</span>
      </div>
      <table className="report-table compact">
        <tbody>
          <tr><td>Meshes</td><td>{d.meshes} ({d.triangles.toLocaleString('nl-NL')} driehoeken){d.vertexColors ? ' · met vertexkleuren' : ''}</td></tr>
          <tr><td>Materialen</td><td>{loaded.materials.length}</td></tr>
          <tr><td>Texturen</td><td>{d.texturesLoaded} geladen{d.texturesFailed ? `, ${d.texturesFailed} mislukt` : ''}{d.images ? ` · ${d.images} afbeelding(en) in het bestand` : ''}</td></tr>
          <tr><td>Afmetingen</td><td>{formatLength(size.width, unit, false)} × {formatLength(size.depth, unit, false)} × {formatLength(size.height, unit)} (b × d × h)</td></tr>
          <tr><td>Schaal</td><td>{scale.every((v) => v === scale[0]) ? `${formatNumber(scale[0], 4)} × (proportioneel)` : scale.map((v) => formatNumber(v, 4)).join(' / ')}</td></tr>
          <tr><td>Oriëntatie</td><td>{rotation.every((r) => r === 0) ? 'zoals in het bestand' : rotation.map((r) => `${Math.round((r * 180) / Math.PI)}°`).join(' / ')}</td></tr>
        </tbody>
      </table>
      {loaded.missingFiles.length > 0 && <div className="warn-box"><AlertTriangle size={14} /> Ontbrekende bestanden: {loaded.missingFiles.join(', ')}. Voeg ze toe met “Bestanden toevoegen”.</div>}
      {loaded.externalFiles.length > 0 && <div className="warn-box"><AlertTriangle size={14} /> Geblokkeerde externe bestanden (bewust niet opgehaald): {loaded.externalFiles.slice(0, 3).join(', ')}{loaded.externalFiles.length > 3 ? ' …' : ''}</div>}
      {d.unsupported.length > 0 && <div className="warn-box"><AlertTriangle size={14} /> Niet ondersteund: {d.unsupported.join(', ')}. Die eigenschappen worden niet getoond.</div>}
      {loaded.warnings.filter((w) => !w.startsWith('Ontbrekende') && !w.startsWith('Het model verwijst') && !w.startsWith('Niet ondersteunde')).map((w) => (
        <div className="warn-box" key={w}><AlertTriangle size={14} /> {w}</div>
      ))}
      <ul className="material-list report">
        {loaded.materials.map((m) => (
          <li key={m.name}>
            <span className="swatch" style={{ background: m.color }} />
            <span className="mat-name">{m.name}</span>
            <span className="muted small">{m.type.replace('Mesh', '').replace('Material', '')}{m.features.length ? ` · ${m.features.join(', ')}` : ''}</span>
            {m.textures.length > 0 && (
              <span className="tex-list">
                {m.textures.map((t, i) => (
                  <span key={i} className={`tex ${t.loaded ? 'ok' : 'fail'}`} title={t.file}>{t.loaded ? '✓' : '✗ niet geladen:'} {t.slot}{!t.loaded && t.file ? ` (${t.file})` : ''}</span>
                ))}
              </span>
            )}
            {m.textures.some((t) => !t.loaded) && <span className="warn-note small">Een niet geladen textuur wordt overgeslagen: het onderdeel toont het materiaal zonder die textuur (bij de basiskleur: de effen kleur). Voeg het ontbrekende bestand toe aan de selectie.</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
