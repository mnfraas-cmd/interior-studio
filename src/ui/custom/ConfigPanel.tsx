import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react';
import { createId } from '../../core/ids';
import { formatLength } from '../../core/units';
import {
  cabinetModule,
  cabinetWidth,
  carcassHeight,
  COMPARTMENT_LABELS,
  compartment,
  fitCompartments,
  HANDLE_LABELS,
  type CabinetConfig,
  type CabinetModule,
  type Compartment,
  type CompartmentType,
  type Handle,
  type ShelfConfig,
} from '../../model/custom';
import { IconButton } from '../IconButton';
import { LengthInput } from '../LengthInput';

/** Instellingen van een kastconfigurator of wandplanken. */

function Row({ label, children, tip }: { label: string; children: React.ReactNode; tip?: string }) {
  return (
    <div className="field-row">
      <label data-tip={tip}>{label}</label>
      {children}
    </div>
  );
}

function Num({ value, onChange, min, max, label }: { value: number; onChange: (v: number) => void; min: number; max: number; label: string }) {
  return <input type="number" className="input text num-small" aria-label={label} min={min} max={max} value={value} onChange={(e) => onChange(Math.max(min, Math.min(max, Math.round(Number(e.target.value) || 0))))} />;
}

const move = <T,>(list: T[], i: number, d: number) => {
  const j = i + d;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
};

export function ShelfPanel({ config, onChange }: { config: ShelfConfig; onChange: (c: ShelfConfig) => void }) {
  const set = (p: Partial<ShelfConfig>) => onChange({ ...config, ...p });
  return (
    <div className="cfg">
      <h4>Wandplanken</h4>
      <Row label="Breedte"><LengthInput ariaLabel="Plankbreedte" value={config.width} min={0.1} max={10} onCommit={(width) => set({ width })} /></Row>
      <Row label="Diepte"><LengthInput ariaLabel="Plankdiepte" value={config.depth} min={0.05} max={2} onCommit={(depth) => set({ depth })} /></Row>
      <Row label="Dikte"><LengthInput ariaLabel="Plankdikte" value={config.thickness} min={0.005} max={0.2} onCommit={(thickness) => set({ thickness })} /></Row>
      <Row label="Aantal"><Num label="Aantal planken" value={config.count} min={1} max={30} onChange={(count) => set({ count })} /></Row>
      <Row label="Tussenafstand"><LengthInput ariaLabel="Tussenafstand" value={config.spacing} min={0.05} max={3} onCommit={(spacing) => set({ spacing })} /></Row>
      <Row label="Onderste plank"><LengthInput ariaLabel="Hoogte onderste plank" value={config.bottom} min={0} max={10} onCommit={(bottom) => set({ bottom })} /></Row>
      <Row label="Bevestiging">
        <select className="mini-select" aria-label="Bevestiging" value={config.brackets} onChange={(e) => set({ brackets: e.target.value as ShelfConfig['brackets'] })}>
          <option value="hidden">Onzichtbaar</option>
          <option value="bracket">Plankdragers</option>
        </select>
      </Row>
    </div>
  );
}

function CompartmentRow({ c, height, onChange, onMove, onRemove, canRemove }: { c: Compartment; height: number; onChange: (c: Compartment) => void; onMove: (d: number) => void; onRemove: () => void; canRemove: boolean }) {
  return (
    <div className="cmp">
      <div className="cmp-head">
        <select className="mini-select" aria-label="Soort vak" value={c.type} onChange={(e) => onChange({ ...c, type: e.target.value as CompartmentType, shelves: e.target.value === 'shelves' || e.target.value === 'door' ? Math.max(c.shelves, 1) : c.shelves, drawers: e.target.value === 'drawers' ? Math.max(c.drawers, 2) : c.drawers })}>
          {Object.entries(COMPARTMENT_LABELS).map(([id, label]) => (
            <option key={id} value={id}>{label}</option>
          ))}
        </select>
        <IconButton tip="Hoger plaatsen" onClick={() => onMove(1)}><ArrowUp size={12} /></IconButton>
        <IconButton tip="Lager plaatsen" onClick={() => onMove(-1)}><ArrowDown size={12} /></IconButton>
        <IconButton tip="Vak verwijderen" disabled={!canRemove} onClick={onRemove}><Trash2 size={12} /></IconButton>
      </div>
      <div className="cmp-fields">
        <label>
          Hoogte
          <LengthInput ariaLabel="Vakhoogte" value={height} min={0.05} max={10} onCommit={(h) => onChange({ ...c, height: h })} />
        </label>
        {['shelves', 'door', 'glassDoor', 'slidingDoor'].includes(c.type) && (
          <label>
            Planken
            <Num label="Aantal legplanken" value={c.shelves} min={0} max={20} onChange={(shelves) => onChange({ ...c, shelves })} />
          </label>
        )}
        {c.type === 'drawers' && (
          <label>
            Lades
            <Num label="Aantal lades" value={c.drawers} min={1} max={12} onChange={(drawers) => onChange({ ...c, drawers })} />
          </label>
        )}
        {(c.type === 'door' || c.type === 'glassDoor') && (
          <label>
            Scharnier
            <select className="mini-select" aria-label="Scharnierkant" value={c.hinge} onChange={(e) => onChange({ ...c, hinge: e.target.value as 'left' | 'right' })}>
              <option value="left">Links</option>
              <option value="right">Rechts</option>
            </select>
          </label>
        )}
      </div>
    </div>
  );
}

function ModuleCard({ m, index, config, onChange, onMove, onDuplicate, onRemove, canRemove, selected, onSelect }: {
  m: CabinetModule; index: number; config: CabinetConfig; onChange: (m: CabinetModule) => void; onMove: (d: number) => void; onDuplicate: () => void; onRemove: () => void; canRemove: boolean; selected: boolean; onSelect: () => void;
}) {
  const baseH = config.base.kind === 'none' ? 0 : config.base.height;
  const carcass = carcassHeight(config);
  const avail = m.kind === 'gap' ? carcass + baseH - m.bridgeBottom - 2 * config.board : carcass - m.raise - 2 * config.board;
  const heights = fitCompartments(m.compartments, Math.max(0.01, avail));
  const setComp = (i: number, c: Compartment) => onChange({ ...m, compartments: m.compartments.map((x, j) => (j === i ? c : x)) });
  return (
    <div className={`module-card${selected ? ' selected' : ''}`} onClick={onSelect}>
      <div className="module-head">
        <strong>Module {index + 1}</strong>
        <span className="muted small">{formatLength(m.width, 'cm')}</span>
        <span className="spacer" />
        <IconButton tip="Naar links" onClick={() => onMove(-1)}><ArrowLeft size={12} /></IconButton>
        <IconButton tip="Naar rechts" onClick={() => onMove(1)}><ArrowRight size={12} /></IconButton>
        <IconButton tip="Dupliceren" onClick={onDuplicate}><Copy size={12} /></IconButton>
        <IconButton tip="Verwijderen" disabled={!canRemove} onClick={onRemove}><Trash2 size={12} /></IconButton>
      </div>
      <Row label="Soort">
        <select className="mini-select" aria-label="Soort module" value={m.kind} onChange={(e) => onChange({ ...m, kind: e.target.value as CabinetModule['kind'], bridge: e.target.value === 'gap' ? true : m.bridge })}>
          <option value="cabinet">Kast</option>
          <option value="gap">Doorgang (leeg, optioneel kast erboven)</option>
        </select>
      </Row>
      <Row label="Breedte"><LengthInput ariaLabel={`Breedte module ${index + 1}`} value={m.width} min={0.1} max={5} onCommit={(width) => onChange({ ...m, width })} /></Row>
      <Row label="Diepte" tip="Leeg = de diepte van de hele kast">
        <LengthInput ariaLabel={`Diepte module ${index + 1}`} value={m.depth} placeholder={`${Math.round(config.depth * 100)} (kast)`} min={0.05} max={config.depth} onCommit={(depth) => onChange({ ...m, depth: Math.abs(depth - config.depth) < 1e-6 ? null : depth })} />
      </Row>
      {m.kind === 'cabinet' ? (
        <Row label="Uitsparing onder" tip="Lege ruimte onder de module, bijvoorbeeld voor een radiator">
          <LengthInput ariaLabel="Uitsparing onder de module" value={m.raise} min={0} max={carcass - 0.1} onCommit={(raise) => onChange({ ...m, raise })} />
        </Row>
      ) : (
        <>
          <label className="check small">
            <input type="checkbox" checked={m.bridge} onChange={(e) => onChange({ ...m, bridge: e.target.checked })} /> Kast boven de doorgang
          </label>
          {m.bridge && (
            <Row label="Onderkant">
              <LengthInput ariaLabel="Onderkant kast boven doorgang" value={m.bridgeBottom} min={0.3} max={config.height - 0.1} onCommit={(bridgeBottom) => onChange({ ...m, bridgeBottom })} />
            </Row>
          )}
        </>
      )}
      {(m.kind === 'cabinet' || m.bridge) && (
        <>
          <div className="muted small">Vakken (van onder naar boven)</div>
          {m.compartments.map((c, i) => (
            <CompartmentRow
              key={c.id}
              c={c}
              height={heights[i]}
              onChange={(nc) => {
                // Een ingevulde hoogte wordt een vaste maat; de andere vakken krijgen de rest naar verhouding.
                if (nc.height !== c.height) {
                  const rest = m.compartments.filter((_, j) => j !== i);
                  const restSum = heights.reduce((s, h, j) => (j === i ? s : s + h), 0);
                  const left = Math.max(0.05 * rest.length, avail - nc.height);
                  onChange({ ...m, compartments: m.compartments.map((x, j) => (j === i ? nc : { ...x, height: restSum > 0 ? (heights[j] / restSum) * left : left / rest.length })) });
                } else setComp(i, nc);
              }}
              onMove={(d) => onChange({ ...m, compartments: move(m.compartments, i, d) })}
              onRemove={() => onChange({ ...m, compartments: m.compartments.filter((_, j) => j !== i) })}
              canRemove={m.compartments.length > 1}
            />
          ))}
          <button type="button" className="btn small" onClick={() => onChange({ ...m, compartments: [...m.compartments, compartment('open', Math.max(0.1, avail / (m.compartments.length + 1)))] })}>
            <Plus size={12} /> Vak toevoegen
          </button>
        </>
      )}
    </div>
  );
}

export function CabinetPanel({ config, onChange, selectedModule, onSelectModule }: { config: CabinetConfig; onChange: (c: CabinetConfig) => void; selectedModule: string | null; onSelectModule: (id: string | null) => void }) {
  const set = (p: Partial<CabinetConfig>) => onChange({ ...config, ...p });
  const width = cabinetWidth(config);
  const setWidth = (w: number) => {
    // Totale breedte: modules naar verhouding mee schalen.
    const f = w / width;
    set({ modules: config.modules.map((m) => ({ ...m, width: Math.round(m.width * f * 100000) / 100000 })) });
  };
  const setModule = (i: number, m: CabinetModule) => set({ modules: config.modules.map((x, j) => (j === i ? m : x)) });
  return (
    <div className="cfg">
      <h4>Afmetingen</h4>
      <Row label="Breedte" tip="Som van de modulebreedtes; modules schalen naar verhouding mee"><LengthInput ariaLabel="Totale breedte" value={width} min={0.1} max={20} onCommit={setWidth} /></Row>
      <Row label="Hoogte"><LengthInput ariaLabel="Totale hoogte" value={config.height} min={0.1} max={6} onCommit={(height) => set({ height })} /></Row>
      <Row label="Diepte"><LengthInput ariaLabel="Totale diepte" value={config.depth} min={0.05} max={3} onCommit={(depth) => set({ depth })} /></Row>
      <Row label="Plaatdikte"><LengthInput ariaLabel="Plaatdikte" value={config.board} min={0.003} max={0.1} onCommit={(board) => set({ board })} /></Row>
      <Row label="Frontdikte"><LengthInput ariaLabel="Frontdikte" value={config.frontThickness} min={0.003} max={0.08} onCommit={(frontThickness) => set({ frontThickness })} /></Row>
      <h4>Uitvoering</h4>
      <Row label="Grepen">
        <select className="mini-select" aria-label="Grepen" value={config.handle} onChange={(e) => set({ handle: e.target.value as Handle })}>
          {Object.entries(HANDLE_LABELS).map(([id, label]) => (
            <option key={id} value={id}>{label}</option>
          ))}
        </select>
      </Row>
      <Row label="Onderkant">
        <select className="mini-select" aria-label="Sokkel of poten" value={config.base.kind} onChange={(e) => set({ base: { ...config.base, kind: e.target.value as CabinetConfig['base']['kind'], height: e.target.value === 'none' ? 0 : config.base.height || 0.08 } })}>
          <option value="none">Geen</option>
          <option value="plinth">Sokkel</option>
          <option value="legs">Poten</option>
        </select>
      </Row>
      {config.base.kind !== 'none' && (
        <Row label={config.base.kind === 'legs' ? 'Pootlengte' : 'Sokkelhoogte'}><LengthInput ariaLabel="Hoogte sokkel of poten" value={config.base.height} min={0.01} max={1} onCommit={(height) => set({ base: { ...config.base, height } })} /></Row>
      )}
      <label className="check small"><input type="checkbox" checked={config.back} onChange={(e) => set({ back: e.target.checked })} /> Achterwand</label>
      <label className="check small"><input type="checkbox" checked={config.top.enabled} onChange={(e) => set({ top: { ...config.top, enabled: e.target.checked } })} /> Bovenblad</label>
      {config.top.enabled && (
        <>
          <Row label="Bladdikte"><LengthInput ariaLabel="Dikte bovenblad" value={config.top.thickness} min={0.005} max={0.2} onCommit={(thickness) => set({ top: { ...config.top, thickness } })} /></Row>
          <Row label="Overstek"><LengthInput ariaLabel="Overstek bovenblad" value={config.top.overhang} min={0} max={0.5} onCommit={(overhang) => set({ top: { ...config.top, overhang } })} /></Row>
        </>
      )}
      <label className="check small"><input type="checkbox" checked={config.cushion.enabled} onChange={(e) => set({ cushion: { ...config.cushion, enabled: e.target.checked } })} /> Zitkussen</label>
      <label className="check small"><input type="checkbox" checked={config.upper.enabled} onChange={(e) => set({ upper: { ...config.upper, enabled: e.target.checked } })} /> Bovenkasten (tegen de muur)</label>
      {config.upper.enabled && (
        <>
          <Row label="Onderkant"><LengthInput ariaLabel="Onderkant bovenkasten" value={config.upper.bottom} min={0.3} max={5} onCommit={(bottom) => set({ upper: { ...config.upper, bottom } })} /></Row>
          <Row label="Hoogte"><LengthInput ariaLabel="Hoogte bovenkasten" value={config.upper.height} min={0.1} max={3} onCommit={(height) => set({ upper: { ...config.upper, height } })} /></Row>
          <Row label="Diepte"><LengthInput ariaLabel="Diepte bovenkasten" value={config.upper.depth} min={0.1} max={config.depth} onCommit={(depth) => set({ upper: { ...config.upper, depth } })} /></Row>
        </>
      )}
      <h4>Modules</h4>
      {config.modules.map((m, i) => (
        <ModuleCard
          key={m.id}
          m={m}
          index={i}
          config={config}
          selected={selectedModule === m.id}
          onSelect={() => onSelectModule(m.id)}
          onChange={(nm) => setModule(i, nm)}
          onMove={(d) => set({ modules: move(config.modules, i, d) })}
          onDuplicate={() => {
            const copy = { ...structuredClone(m), id: createId('mod'), compartments: m.compartments.map((c) => ({ ...c, id: createId('vak') })) };
            set({ modules: [...config.modules.slice(0, i + 1), copy, ...config.modules.slice(i + 1)] });
          }}
          onRemove={() => set({ modules: config.modules.filter((x) => x.id !== m.id) })}
          canRemove={config.modules.length > 1}
        />
      ))}
      <button type="button" className="btn small wide" onClick={() => set({ modules: [...config.modules, cabinetModule(0.6, [compartment('door', carcassHeight(config), { shelves: 2 })])] })}>
        <Plus size={12} /> Module toevoegen
      </button>
    </div>
  );
}
