import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ArrowLeftRight,
  Copy,
  DoorOpen,
  FlipHorizontal2,
  Image as ImageIcon,
  Package,
  PanelRightClose,
  PanelRightOpen,
  Ruler,
  Scaling,
  Square,
  SquareDashed,
  Trash2,
  Split,
} from 'lucide-react';
import { formatLength, formatNumber } from '../core/units';
import { perimeter, polygonArea } from '../core/polygon';
import { distance } from '../core/vec';
import { computeWallGeometries, faceInfo } from '../core/walls';
import { setWallAngle, setWallLength, moveJoinedPoint, clampOpenings } from '../model/edit';
import { OPENING_DEFAULTS } from '../model/factory';
import { LIMITS } from '../model/limits';
import type {
  AreaElement,
  BlockElement,
  DesignElement,
  DimensionElement,
  GuideElement,
  OpeningElement,
  OpeningKind,
  RoomElement,
  Underlay,
  WallElement,
  WallSide,
} from '../model/types';
import { useDrawStore } from '../store/drawStore';
import { useProjectStore } from '../store/projectStore';
import { useActiveFloor, useSelectedElement, useSelectedUnderlay } from '../store/selectors';
import { useUiStore } from '../store/uiStore';
import { faceRoomName } from '../viewport/toolActions';
import { IconButton } from './IconButton';
import { FurnitureProperties } from './FurnitureProperties';
import { FurnitureLightSection } from './visual/FurnitureLightSection';
import { LightProperties } from './visual/LightProperties';
import { CopyToVariantsButton } from './project/CopyToVariantsDialog';
import { openReplace } from './project/ReplaceProductDialog';
import { Repeat } from 'lucide-react';
import { TreatmentSection } from './project/TreatmentSection';

/** Inrichting of afwerking van het geselecteerde element naar andere varianten kopiëren. */
function VariantCopySection({ element }: { element: DesignElement }) {
  const face = useUiStore((s) => s.selectedFace);
  let btn: ReactNode = null;
  if (element.type === 'furniture' || element.type === 'block') btn = <CopyToVariantsButton what={{ elementIds: [element.id] }} label={element.name} />;
  else if (element.type === 'area') btn = <CopyToVariantsButton what={{ finishOf: { kind: 'floor', areaId: element.id } }} label={`Vloer van ${element.name}`} />;
  else if (element.type === 'wall') btn = <CopyToVariantsButton what={{ finishOf: { kind: 'wall', wallId: element.id, side: face ?? 'left' } }} label={`Afwerking ${element.name} (${face === 'right' ? 'rechterzijde' : 'linkerzijde'})`} />;
  else if (element.type === 'opening' && element.treatment) btn = <CopyToVariantsButton what={{ finishOf: { kind: 'treatment', openingId: element.id } }} label={`Raambekleding ${element.name}`} />;
  if (!btn) return null;
  return <div className="section">{btn}</div>;
}
import { Sofa } from 'lucide-react';
import { InfoTip } from './InfoTip';
import { LengthInput } from './LengthInput';
import { ValueInput } from './ValueInput';
import { FinishEditor } from './material/FinishEditor';
import { useCustomEditorStore } from '../store/customEditorStore';
import { faceKey } from '../core/surfaces';
import { allFaceSurfaces, effectiveFinishes } from '../core/surfaces';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field-row">
      <label>{label}</label>
      {children}
    </div>
  );
}

function Section({ title, info, children }: { title: string; info?: string; children: ReactNode }) {
  return (
    <div className="section">
      <h3 className="section-title">
        {title}
        {info && <InfoTip text={info} />}
      </h3>
      {children}
    </div>
  );
}

function ReadOnly({ children }: { children: ReactNode }) {
  return <span className="readonly-value">{children}</span>;
}

function NameInput({ value, onCommit }: { value: string; onCommit: (name: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <input
      className="input text"
      aria-label="Naam"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => (text.trim() && text !== value ? onCommit(text.trim()) : setText(value))}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

const toDeg = (r: number) => (r * 180) / Math.PI;
const formatDegrees = (radians: number) => formatNumber(toDeg(radians), 1);
const parseDegrees = (text: string) => {
  const value = Number(text.replace(',', '.').replace('°', '').trim());
  if (!Number.isFinite(value) || text.trim() === '') return null;
  return (((value % 360) + 360) % 360) * (Math.PI / 180);
};

function usePatch(element: DesignElement) {
  const updateElement = useProjectStore((s) => s.updateElement);
  return useCallback(
    (patch: Partial<DesignElement>, label: string) => updateElement(element.id, patch, `${element.name}: ${label}`),
    [element.id, element.name, updateElement],
  );
}

/** Bewerking die aangesloten muren meeneemt, als één undo-stap. */
function commitEdit(label: string, edit: (draft: Parameters<Parameters<ReturnType<typeof useProjectStore.getState>['commit']>[1]>[0], origin: ReturnType<typeof useProjectStore.getState>['project']) => void) {
  const store = useProjectStore.getState();
  const origin = store.project;
  store.commit(label, (draft) => edit(draft, origin));
}

function SizeRows({ element }: { element: BlockElement | RoomElement }) {
  const patch = usePatch(element);
  const size = { min: LIMITS.minSize, max: LIMITS.maxSize };
  return (
    <>
      <Row label={element.type === 'room' ? 'Breedte (X)' : 'Breedte'}>
        <LengthInput ariaLabel="Breedte" value={element.width} {...size} onCommit={(width) => patch({ width }, 'breedte')} />
      </Row>
      <Row label={element.type === 'room' ? 'Diepte (Z)' : 'Diepte'}>
        <LengthInput ariaLabel="Diepte" value={element.depth} {...size} onCommit={(depth) => patch({ depth }, 'diepte')} />
      </Row>
      <Row label="Hoogte">
        <LengthInput ariaLabel="Hoogte" value={element.height} {...size} onCommit={(height) => patch({ height }, 'hoogte')} />
      </Row>
    </>
  );
}

function PositionFields({ element }: { element: BlockElement | RoomElement }) {
  const patch = usePatch(element);
  return (
    <Section title="Positie" info="Middelpunt in het grondvlak, gemeten vanaf het nulpunt van de assen.">
      <div className="field-pair">
        {(['x', 'z'] as const).map((axis) => (
          <div className="axis" key={axis}>
            <span>{axis.toUpperCase()}</span>
            <LengthInput
              ariaLabel={`Positie ${axis.toUpperCase()}`}
              value={element.position[axis]}
              min={-LIMITS.maxCoordinate}
              max={LIMITS.maxCoordinate}
              onCommit={(v) => patch({ position: { ...element.position, [axis]: v } }, `positie ${axis.toUpperCase()}`)}
            />
          </div>
        ))}
      </div>
    </Section>
  );
}

function RoomProperties({ room }: { room: RoomElement }) {
  const patch = usePatch(room);
  const convert = useProjectStore((s) => s.convertRoomToWalls);
  const select = useUiStore((s) => s.select);
  return (
    <>
      <Section title="Binnenmaten" info="Maten van wand tot wand, aan de binnenkant.">
        <SizeRows element={room} />
      </Section>
      <Section title="Constructie">
        <Row label="Wanddikte">
          <LengthInput ariaLabel="Wanddikte" value={room.wallThickness} min={LIMITS.minWallThickness} max={LIMITS.maxWallThickness} onCommit={(wallThickness) => patch({ wallThickness }, 'wanddikte')} />
        </Row>
      </Section>
      <PositionFields element={room} />
      <Section title="Omzetten" info="Een kamer uit fase 1 is één blok. Zet hem om naar vier losse muren en een vloer om muren apart te bewerken en ramen en deuren te plaatsen.">
        <button type="button" className="btn wide" onClick={() => select(convert(room.id)[0] ?? null)}>
          <Split size={14} /> Omzetten naar losse muren
        </button>
      </Section>
    </>
  );
}

function BlockProperties({ block }: { block: BlockElement }) {
  const patch = usePatch(block);
  const [color, setColor] = useState(block.color);
  useEffect(() => setColor(block.color), [block.color]);
  return (
    <>
      <Section title="Afmetingen" info="Werkelijke buitenmaten van het object.">
        <SizeRows element={block} />
      </Section>
      <PositionFields element={block} />
      <Section title="Plaatsing">
        <Row label="Boven vloer">
          <LengthInput ariaLabel="Hoogte boven vloer" value={block.elevation} min={0} max={LIMITS.maxSize} onCommit={(elevation) => patch({ elevation }, 'hoogte boven vloer')} />
        </Row>
        <Row label="Rotatie">
          <ValueInput ariaLabel="Rotatie in graden" value={block.rotation} format={formatDegrees} parse={parseDegrees} step={Math.PI / 180} suffix="°" onCommit={(rotation) => patch({ rotation }, 'rotatie')} />
        </Row>
      </Section>
      <Section title="Materiaal" info="Maatwerkobject: het materiaal wordt op ware grootte op alle zijden geprojecteerd.">
        <FinishEditor target={{ kind: 'block', blockId: block.id }} />
      </Section>
      <Section title="Weergave" info="Kleur zonder materiaal.">
        <Row label="Kleur">
          <input type="color" className="color-input" aria-label="Kleur" value={color} onChange={(e) => setColor(e.target.value)} onBlur={() => color !== block.color && patch({ color }, 'kleur')} />
        </Row>
      </Section>
    </>
  );
}

function useFloorGeometry(wall: WallElement) {
  const elements = useProjectStore((s) => s.project.elements);
  return useMemo(() => {
    const walls = elements.filter((e): e is WallElement => e.type === 'wall' && e.floorId === wall.floorId);
    const openings = elements.filter((e): e is OpeningElement => e.type === 'opening' && e.floorId === wall.floorId);
    const areas = elements.filter((e): e is AreaElement => e.type === 'area' && e.floorId === wall.floorId);
    const all = computeWallGeometries(walls, openings);
    return { geometry: all.get(wall.id), all, areas, openings: openings.filter((o) => o.wallId === wall.id) };
  }, [elements, wall.floorId, wall.id]);
}

function WallProperties({ wall }: { wall: WallElement }) {
  const patch = usePatch(wall);
  const unit = useProjectStore((s) => s.project.settings.displayUnit);
  const selectedFace = useUiStore((s) => s.selectedFace);
  const select = useUiStore((s) => s.select);
  const { geometry, areas, openings, all } = useFloorGeometry(wall);
  const inheritedFace = (side: WallSide) => {
    const faces = allFaceSurfaces(all.values());
    const f = faces.find((x) => x.wallId === wall.id && x.side === side);
    return !!f && effectiveFinishes(faces).get(faceKey(wall.id, side)) !== f.finish;
  };
  const length = distance(wall.a, wall.b);
  const angle = Math.atan2(wall.b.z - wall.a.z, wall.b.x - wall.a.x);

  const movePoint = (key: 'a' | 'b', axis: 'x' | 'z', value: number) =>
    commitEdit(`${wall.name}: punt ${key.toUpperCase()} verplaatsen`, (draft, origin) =>
      moveJoinedPoint(draft, origin, wall.floorId, wall[key], { ...wall[key], [axis]: value }),
    );

  return (
    <>
      <Section title="Maten" info="Lengte over de hartlijn. Aangesloten muren rekken automatisch mee.">
        <Row label="Lengte">
          <LengthInput ariaLabel="Lengte" value={length} min={0.01} max={LIMITS.maxSize} onCommit={(l) => commitEdit(`${wall.name}: lengte`, (d, o) => setWallLength(d, o, wall.id, l))} />
        </Row>
        <Row label="Dikte">
          <LengthInput ariaLabel="Dikte" value={wall.thickness} min={LIMITS.minWallThickness} max={LIMITS.maxWallThickness} onCommit={(thickness) => patch({ thickness }, 'dikte')} />
        </Row>
        <Row label="Hoogte">
          <LengthInput ariaLabel="Hoogte" value={wall.height} min={0.05} max={LIMITS.maxSize} onCommit={(height) => patch({ height }, 'hoogte')} />
        </Row>
        <Row label="Hoek">
          <ValueInput ariaLabel="Hoek in graden" value={((angle % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)} format={formatDegrees} parse={parseDegrees} step={Math.PI / 180} suffix="°" onCommit={(a) => commitEdit(`${wall.name}: hoek`, (d, o) => setWallAngle(d, o, wall.id, a))} />
        </Row>
      </Section>
      <Section title="Punten" info="Begin- (A) en eindpunt (B) van de hartlijn. Je kunt ze in de werkruimte ook verslepen.">
        {(['a', 'b'] as const).map((key) => (
          <div className="field-pair labeled" key={key}>
            {(['x', 'z'] as const).map((axis) => (
              <div className="axis" key={axis}>
                <span>{`${key.toUpperCase()}${axis}`}</span>
                <LengthInput ariaLabel={`Punt ${key.toUpperCase()} ${axis.toUpperCase()}`} value={wall[key][axis]} min={-LIMITS.maxCoordinate} max={LIMITS.maxCoordinate} onCommit={(v) => movePoint(key, axis, v)} />
              </div>
            ))}
          </div>
        ))}
      </Section>
      {geometry && (
        <Section title="Wandvlakken" info="Iedere kant van de muur is een eigen vlak met een eigen materiaal. Klik in 3D op een wandvlak om het te selecteren. Materialen staan op ware grootte (UV in meters): groter maken van de muur of een opening toevoegen rekt niets uit.">
          {(['left', 'right'] as WallSide[]).map((side) => {
            const info = faceInfo(geometry, side);
            return (
              <button key={side} type="button" className={`face-row${selectedFace === side ? ' selected' : ''}`} onClick={() => select(wall.id, selectedFace === side ? null : side)}>
                <span className="face-name">{faceRoomName(wall, side, areas)}</span>
                <span className="face-meta">
                  {formatLength(info.length, unit)} · {formatNumber(info.netArea, 2)} m² netto
                </span>
              </button>
            );
          })}
          {selectedFace && (
            <div className="face-detail">
              <Row label="Bruto">
                <ReadOnly>{formatNumber(faceInfo(geometry, selectedFace).grossArea, 2)} m²</ReadOnly>
              </Row>
            </div>
          )}
          {selectedFace && <FinishEditor target={{ kind: 'wall', wallId: wall.id, side: selectedFace }} inherited={inheritedFace(selectedFace)} />}
          {selectedFace && (
            <button type="button" className="btn small wide" onClick={() => useCustomEditorStore.getState().openChooser({ wall: { wallId: wall.id, side: selectedFace } })}>
              Maatwerk tegen deze wandzijde
            </button>
          )}
          {!selectedFace && (
            <button type="button" className="btn small wide" onClick={() => useUiStore.getState().openWallView(wall.id, 'left')}>
              Wandaanzicht openen
            </button>
          )}
        </Section>
      )}
      <Section title="Openingen">
        {openings.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>Geen. Kies Deur, Raam of Doorgang en klik op deze muur.</p>
        ) : (
          <ul className="element-list">
            {[...openings].sort((p, q) => p.offset - q.offset).map((o) => (
              <li key={o.id}>
                <button type="button" onClick={() => select(o.id)}>
                  <DoorOpen size={14} />
                  <span className="name">{o.name}</span>
                  <span className="meta">{formatLength(o.width, unit)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Richting">
        <button
          type="button"
          className="btn wide"
          data-tip={'Draai begin- en eindpunt om\nOpeningen blijven op hun plek'}
          onClick={() =>
            commitEdit(`${wall.name}: richting omdraaien`, (draft) => {
              const w = draft.elements.find((e) => e.id === wall.id) as WallElement;
              [w.a, w.b] = [w.b, w.a];
              w.faces = { left: w.faces.right, right: w.faces.left };
              for (const e of draft.elements) if (e.type === 'opening' && e.wallId === wall.id) {
                e.offset = length - e.offset;
                e.hingeAtEnd = !e.hingeAtEnd;
                e.opensToRight = !e.opensToRight;
              }
            })
          }
        >
          <ArrowLeftRight size={14} /> Richting omdraaien
        </button>
      </Section>
    </>
  );
}

function OpeningProperties({ opening }: { opening: OpeningElement }) {
  const patch = usePatch(opening);
  const wall = useProjectStore((s) => s.project.elements.find((e) => e.id === opening.wallId)) as WallElement | undefined;
  const select = useUiStore((s) => s.select);
  if (!wall) return null;
  const len = distance(wall.a, wall.b);
  const fromStart = opening.offset - opening.width / 2;
  const fromEnd = len - opening.offset - opening.width / 2;
  const setOffset = (offset: number) =>
    useProjectStore.getState().commit(`${opening.name}: positie`, (draft) => {
      const o = draft.elements.find((e) => e.id === opening.id) as OpeningElement;
      o.offset = offset;
      clampOpenings(draft, [wall.id]);
    });

  const areas = useProjectStore.getState().project.elements.filter((e): e is AreaElement => e.type === 'area' && e.floorId === wall.floorId);
  return (
    <>
      <Section title="Maatwerk" info="Ontwerp een kast rondom deze opening, op basis van de werkelijke wandmaten. Kies aan welke kant van de muur de kast komt.">
        <div className="button-row left wrap">
          {(['left', 'right'] as WallSide[]).map((side) => (
            <button key={side} type="button" className="btn small" onClick={() => useCustomEditorStore.getState().openChooser({ wall: { wallId: wall.id, side, openingId: opening.id } })}>
              Kast rondom opening · {faceRoomName(wall, side, areas)}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Soort">
        <div className="segmented wide" role="group" aria-label="Soort opening">
          {(['door', 'window', 'passage'] as OpeningKind[]).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={opening.kind === k}
              onClick={() => patch({ kind: k, sill: OPENING_DEFAULTS[k].sill, name: OPENING_DEFAULTS[k].name } as Partial<OpeningElement>, 'soort')}
            >
              {OPENING_DEFAULTS[k].name}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Maten">
        <Row label="Breedte">
          <LengthInput ariaLabel="Breedte" value={opening.width} min={0.05} max={len} onCommit={(width) => patch({ width } as Partial<OpeningElement>, 'breedte')} />
        </Row>
        <Row label="Hoogte">
          <LengthInput ariaLabel="Hoogte" value={opening.height} min={0.05} max={wall.height} onCommit={(height) => patch({ height } as Partial<OpeningElement>, 'hoogte')} />
        </Row>
        <Row label="Borstwering">
          <LengthInput ariaLabel="Borstwering" value={opening.sill} min={0} max={wall.height} onCommit={(sill) => patch({ sill } as Partial<OpeningElement>, 'borstwering')} />
        </Row>
      </Section>
      <Section title="Positie in de muur" info="Afstanden vanaf de hartlijnpunten A en B van de muur tot de rand van de opening.">
        <Row label="Vanaf A">
          <LengthInput ariaLabel="Afstand vanaf begin muur" value={fromStart} min={0} max={len} onCommit={(v) => setOffset(v + opening.width / 2)} />
        </Row>
        <Row label="Vanaf B">
          <LengthInput ariaLabel="Afstand vanaf eind muur" value={fromEnd} min={0} max={len} onCommit={(v) => setOffset(len - v - opening.width / 2)} />
        </Row>
        <Row label="Muur">
          <button type="button" className="link-btn" onClick={() => select(wall.id)}>
            {wall.name}
          </button>
        </Row>
      </Section>
      {opening.kind === 'door' && (
        <Section title="Draairichting" info="Uit Floorplanner overgenomen op basis van de spiegelvlaggen. Klopt het niet met je woning? Draai hier om.">
          <div className="button-row">
            <button type="button" className="btn small" onClick={() => patch({ hingeAtEnd: !opening.hingeAtEnd } as Partial<OpeningElement>, 'scharnierkant')}>
              <FlipHorizontal2 size={14} /> Scharnierkant
            </button>
            <button type="button" className="btn small" onClick={() => patch({ opensToRight: !opening.opensToRight } as Partial<OpeningElement>, 'draaizijde')}>
              <ArrowLeftRight size={14} /> Draaizijde
            </button>
          </div>
        </Section>
      )}
    </>
  );
}

function AreaProperties({ area }: { area: AreaElement }) {
  const unit = useProjectStore((s) => s.project.settings.displayUnit);
  return (
    <Section title="Vloer" info="Netto vloeroppervlak binnen de contour. Versleep de hoekpunten in de werkruimte om de vorm aan te passen.">
      <Row label="Oppervlak">
        <ReadOnly>{formatNumber(polygonArea(area.points), 2)} m²</ReadOnly>
      </Row>
      <Row label="Omtrek">
        <ReadOnly>{formatLength(perimeter(area.points), unit)}</ReadOnly>
      </Row>
      <Row label="Hoekpunten">
        <ReadOnly>{area.points.length}</ReadOnly>
      </Row>
      <h4 className="sub-title">Vloer</h4>
      <FinishEditor target={{ kind: 'floor', areaId: area.id }} />
      <h4 className="sub-title">Plafond</h4>
      <FinishEditor target={{ kind: 'ceiling', areaId: area.id }} />
    </Section>
  );
}

function DimensionProperties({ dim }: { dim: DimensionElement }) {
  const patch = usePatch(dim);
  const unit = useProjectStore((s) => s.project.settings.displayUnit);
  return (
    <Section title="Maatlijn">
      <Row label="Maat">
        <ReadOnly>{formatLength(distance(dim.a, dim.b), unit)}</ReadOnly>
      </Row>
      <Row label="Afstand lijn">
        <LengthInput ariaLabel="Afstand van de maatlijn" value={dim.offset} min={-5} max={5} onCommit={(offset) => patch({ offset } as Partial<DimensionElement>, 'afstand')} />
      </Row>
    </Section>
  );
}

function GuideProperties({ guide }: { guide: GuideElement }) {
  const patch = usePatch(guide);
  const unit = useProjectStore((s) => s.project.settings.displayUnit);
  return (
    <Section title="Hulplijn" info="Een lijn uit de geïmporteerde plattegrond. Heeft geen invloed op de constructie.">
      <Row label="Lengte">
        <ReadOnly>{formatLength(distance(guide.a, guide.b), unit)}</ReadOnly>
      </Row>
      <Row label="Gestippeld">
        <input type="checkbox" checked={guide.dashed} onChange={(e) => patch({ dashed: e.target.checked } as Partial<GuideElement>, 'stijl')} />
      </Row>
    </Section>
  );
}

function UnderlayProperties({ underlay }: { underlay: Underlay }) {
  const update = useProjectStore((s) => s.updateUnderlay);
  const remove = useProjectStore((s) => s.removeUnderlay);
  const select = useUiStore((s) => s.select);
  const [opacity, setOpacity] = useState(underlay.opacity);
  useEffect(() => setOpacity(underlay.opacity), [underlay.opacity]);
  const width = underlay.pixelWidth * underlay.metersPerPixel;

  return (
    <>
      <div className="element-type">
        <ImageIcon size={12} /> Onderlegger · {underlay.sourceKind === 'pdf' ? 'PDF' : 'afbeelding'}
      </div>
      <Section title="Algemeen">
        <Row label="Naam">
          <NameInput value={underlay.name} onCommit={(name) => update(underlay.id, { name }, 'Onderlegger hernoemen')} />
        </Row>
        <Row label="Zichtbaar">
          <input type="checkbox" checked={underlay.visible} onChange={(e) => update(underlay.id, { visible: e.target.checked })} />
        </Row>
        <Row label="Vergrendeld">
          <input type="checkbox" checked={underlay.locked} onChange={(e) => update(underlay.id, { locked: e.target.checked })} />
        </Row>
        <Row label="Transparantie">
          <input
            type="range"
            min={0.1}
            max={1}
            step={0.05}
            value={opacity}
            aria-label="Dekking"
            onChange={(e) => setOpacity(Number(e.target.value))}
            onPointerUp={() => opacity !== underlay.opacity && update(underlay.id, { opacity }, 'Transparantie')}
            onKeyUp={() => opacity !== underlay.opacity && update(underlay.id, { opacity }, 'Transparantie')}
          />
        </Row>
      </Section>
      <Section title="Schaal" info="Kalibreren is het nauwkeurigst: klik twee punten waarvan je de werkelijke afstand weet, bijvoorbeeld een buitenmaat die op de tekening staat.">
        <Row label="Status">
          <ReadOnly>{underlay.calibrated ? 'Gekalibreerd' : 'Nog niet gekalibreerd'}</ReadOnly>
        </Row>
        <Row label="Breedte">
          <LengthInput ariaLabel="Breedte van de afbeelding" value={width} min={0.1} max={1000} onCommit={(w) => update(underlay.id, { metersPerPixel: w / underlay.pixelWidth }, 'Schaal onderlegger')} />
        </Row>
        <button
          type="button"
          className="btn wide"
          onClick={() => {
            if (underlay.locked) update(underlay.id, { locked: false });
            useDrawStore.getState().reset();
            useUiStore.getState().setTool('calibrate');
          }}
        >
          <Scaling size={14} /> Kalibreren met twee punten
        </button>
      </Section>
      <Section title="Positie">
        <div className="field-pair">
          {(['x', 'z'] as const).map((axis) => (
            <div className="axis" key={axis}>
              <span>{axis.toUpperCase()}</span>
              <LengthInput ariaLabel={`Positie ${axis.toUpperCase()}`} value={underlay.position[axis]} min={-LIMITS.maxCoordinate} max={LIMITS.maxCoordinate} onCommit={(v) => update(underlay.id, { position: { ...underlay.position, [axis]: v } })} />
            </div>
          ))}
        </div>
        <Row label="Rotatie">
          <ValueInput ariaLabel="Rotatie onderlegger" value={underlay.rotation} format={formatDegrees} parse={parseDegrees} step={Math.PI / 180} suffix="°" onCommit={(rotation) => update(underlay.id, { rotation }, 'Rotatie onderlegger')} />
        </Row>
      </Section>
      <div className="prop-actions">
        <button
          type="button"
          className="btn danger"
          onClick={() => {
            remove(underlay.id);
            select(null);
          }}
        >
          <Trash2 size={14} /> Verwijderen
        </button>
      </div>
    </>
  );
}

function FloorProperties() {
  const project = useProjectStore((s) => s.project);
  const renameFloor = useProjectStore((s) => s.renameFloor);
  const updateFloor = useProjectStore((s) => s.updateFloor);
  const unit = project.settings.displayUnit;
  const floor = useActiveFloor();
  const count = project.elements.filter((e) => e.floorId === floor.id).length;

  return (
    <>
      <p className="muted" style={{ marginTop: 0 }}>Niets geselecteerd. Klik op een muur, vloer of opening in de werkruimte of in de lijst links.</p>
      <Section title="Verdieping">
        <Row label="Naam">
          <NameInput value={floor.name} onCommit={(name) => renameFloor(floor.id, name)} />
        </Row>
        <Row label="Vloerniveau">
          <LengthInput ariaLabel="Vloerniveau" value={floor.elevation} min={-50} max={500} onCommit={(elevation) => updateFloor(floor.id, { elevation })} />
        </Row>
        <Row label="Hoogte">
          <LengthInput ariaLabel="Verdiepingshoogte" value={floor.height} min={0.5} max={20} onCommit={(height) => updateFloor(floor.id, { height })} />
        </Row>
        <Row label="Elementen">
          <ReadOnly>{count}</ReadOnly>
        </Row>
        <Row label="Eenheid">
          <ReadOnly>{unit}</ReadOnly>
        </Row>
      </Section>
      <Section title="Sneltoetsen">
        <div className="muted">
          ⌘Z ongedaan maken · ⇧⌘Z opnieuw
          <br />⌘S opslaan · ⌘D dupliceren · ⌫ verwijderen
          <br />V selecteren · H pannen · F passend
          <br />W muur · R ruimte · D deur · A vloer · M maatlijn
          <br />Tijdens tekenen: typ een maat + Enter, Esc stopt
        </div>
      </Section>
    </>
  );
}

const TYPE_LABEL: Record<DesignElement['type'], { label: string; icon: ReactNode }> = {
  furniture: { label: 'Product', icon: <Sofa size={12} /> },
  room: { label: 'Kamer (fase 1)', icon: <SquareDashed size={12} /> },
  block: { label: 'Blok', icon: <Package size={12} /> },
  wall: { label: 'Muur', icon: <Square size={12} /> },
  opening: { label: 'Opening', icon: <DoorOpen size={12} /> },
  area: { label: 'Vloer', icon: <SquareDashed size={12} /> },
  dimension: { label: 'Maatlijn', icon: <Ruler size={12} /> },
  guide: { label: 'Hulplijn', icon: <Ruler size={12} /> },
};

export function PropertiesPanel() {
  const collapsed = useUiStore((s) => s.rightCollapsed);
  const toggle = useUiStore((s) => s.toggleRight);
  const select = useUiStore((s) => s.select);
  const element = useSelectedElement();
  const underlay = useSelectedUnderlay();
  const selectedId = useUiStore((s) => s.selectedId);
  const light = useProjectStore((s) => s.project.lights.find((l) => l.id === selectedId));
  const patchName = useProjectStore((s) => s.updateElement);
  const removeElement = useProjectStore((s) => s.removeElement);
  const duplicateElement = useProjectStore((s) => s.duplicateElement);

  return (
    <aside className={`panel right${collapsed ? ' collapsed' : ''}`} aria-label="Eigenschappen">
      <div className="panel-header">
        {!collapsed && <span>Eigenschappen</span>}
        <IconButton tip={collapsed ? 'Paneel uitklappen' : 'Paneel inklappen'} tipPos="left" onClick={toggle}>
          {collapsed ? <PanelRightOpen size={15} /> : <PanelRightClose size={15} />}
        </IconButton>
      </div>

      {!collapsed && (
        <div className="panel-body">
          {underlay && <UnderlayProperties underlay={underlay} />}
          {light && <LightProperties light={light} />}
          {light && !light.furnitureId && (
            <div className="section">
              <CopyToVariantsButton what={{ lightIds: [light.id] }} label={light.name} />
            </div>
          )}
          {!element && !underlay && !light && <FloorProperties />}
          {element && (
            <>
              <div className="element-type">
                {TYPE_LABEL[element.type].icon}
                {element.type === 'opening' ? OPENING_DEFAULTS[element.kind].name : TYPE_LABEL[element.type].label}
              </div>
              <Section title="Algemeen">
                <Row label="Naam">
                  <NameInput value={element.name} onCommit={(name) => patchName(element.id, { name }, 'Naam wijzigen')} />
                </Row>
              </Section>
              {element.type === 'room' && <RoomProperties room={element} />}
              {element.type === 'block' && <BlockProperties block={element} />}
              {element.type === 'wall' && <WallProperties wall={element} />}
              {element.type === 'opening' && <OpeningProperties opening={element} />}
              {element.type === 'area' && <AreaProperties area={element} />}
              {element.type === 'dimension' && <DimensionProperties dim={element} />}
              {element.type === 'guide' && <GuideProperties guide={element} />}
              {element.type === 'furniture' && <FurnitureProperties furniture={element} />}
              {element.type === 'furniture' && (
                <div className="section">
                  <button type="button" className="btn small wide" onClick={() => openReplace(element.id)}>
                    <Repeat size={13} /> Vervangen door alternatief…
                  </button>
                </div>
              )}
              {element.type === 'furniture' && <FurnitureLightSection furniture={element} />}
              {element.type === 'opening' && element.kind !== 'passage' && <TreatmentSection opening={element} />}
              <VariantCopySection element={element} />
              <div className="prop-actions">
                {element.type !== 'opening' && element.type !== 'guide' && (
                  <button type="button" className="btn" onClick={() => select(duplicateElement(element.id))}>
                    <Copy size={14} /> Dupliceren
                  </button>
                )}
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => {
                    removeElement(element.id);
                    select(null);
                  }}
                >
                  <Trash2 size={14} /> Verwijderen
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </aside>
  );
}
