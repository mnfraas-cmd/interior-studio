import {
  ChevronDown,
  ChevronRight,
  DoorOpen,
  Eye,
  EyeOff,
  Hand,
  ImagePlus,
  LayoutPanelTop,
  Lock,
  MousePointer2,
  PanelLeftClose,
  PanelLeftOpen,
  PenLine,
  Ruler,
  Scaling,
  Square,
  SquareDashed,
  Unlock,
  Wand2,
  RectangleHorizontal,
  Spline,
  Package,
  Minus,
  AppWindow,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { formatLength, formatNumber } from '../core/units';
import { polygonArea } from '../core/polygon';
import { distance } from '../core/vec';
import type { DesignElement } from '../model/types';
import { useDrawStore } from '../store/drawStore';
import { useProjectStore } from '../store/projectStore';
import { useStatusStore } from '../store/projectActions';
import { useActiveFloor } from '../store/selectors';
import { useUiStore, type Tool, type Workspace } from '../store/uiStore';
import { createRoomsFromWalls } from '../viewport/toolActions';
import { IconButton } from './IconButton';
import { LibraryPanel } from './LibraryPanel';
import { MaterialLibraryPanel } from './material/MaterialLibraryPanel';
import { InfoTip } from './InfoTip';
import { LightingPanel } from './visual/LightingPanel';
import { ProjectNav } from './project/ProjectNav';
import { VisualizePanel } from './visual/VisualizePanel';
import { LengthInput } from './LengthInput';

const PLANNED: Partial<Record<Workspace, { title: string; items: string[] }>> = {};

interface ToolDef {
  id: Tool;
  label: string;
  icon: ReactNode;
  tip: string;
}

const COMMON: ToolDef[] = [
  { id: 'select', label: 'Selecteren', icon: <MousePointer2 size={16} />, tip: 'Selecteren en verplaatsen  V\nKlik op een element; sleep om te verplaatsen' },
  { id: 'pan', label: 'Pannen', icon: <Hand size={16} />, tip: 'Pannen  H\nLinkermuisknop verschuift de weergave' },
];

const BUILD: ToolDef[] = [
  { id: 'wall', label: 'Muur', icon: <PenLine size={16} />, tip: 'Muur tekenen  W\nKlik punt na punt. Typ een maat + Enter voor een exacte lengte.\nDubbelklik of Esc om te stoppen.' },
  { id: 'rect', label: 'Ruimte', icon: <RectangleHorizontal size={16} />, tip: 'Rechthoekige ruimte  R\nKlik twee hoeken: vier muren plus vloer' },
  { id: 'door', label: 'Deur', icon: <DoorOpen size={16} />, tip: 'Deur plaatsen  D\nKlik op een muur' },
  { id: 'window', label: 'Raam', icon: <AppWindow size={16} />, tip: 'Raam plaatsen\nKlik op een muur' },
  { id: 'passage', label: 'Doorgang', icon: <Minus size={16} />, tip: 'Doorgang plaatsen\nOpening zonder deur, klik op een muur' },
  { id: 'area', label: 'Vloer', icon: <Spline size={16} />, tip: 'Vloer met vrije vorm  A\nKlik de hoekpunten; klik het eerste punt om te sluiten' },
  { id: 'dimension', label: 'Maatlijn', icon: <Ruler size={16} />, tip: 'Maatlijn  M\nKlik begin- en eindpunt' },
];

function ToolButton({ def, active, onClick }: { def: ToolDef; active: boolean; onClick: () => void }) {
  return (
    <button type="button" className="tool-btn" aria-pressed={active} onClick={onClick} data-tip={def.tip} data-tip-pos="right">
      {def.icon}
      {def.label}
    </button>
  );
}

function ToolGrid({ tools }: { tools: ToolDef[] }) {
  const tool = useUiStore((s) => s.tool);
  const setTool = useUiStore((s) => s.setTool);
  return (
    <div className="tool-grid">
      {tools.map((t) => (
        <ToolButton
          key={t.id}
          def={t}
          active={tool === t.id}
          onClick={() => {
            useDrawStore.getState().reset();
            setTool(t.id);
          }}
        />
      ))}
    </div>
  );
}

function describe(e: DesignElement, unit: 'mm' | 'cm' | 'm'): string {
  switch (e.type) {
    case 'wall':
      return formatLength(distance(e.a, e.b), unit);
    case 'area':
      return `${formatNumber(polygonArea(e.points), 2)} m²`;
    case 'opening':
      return formatLength(e.width, unit);
    case 'dimension':
      return formatLength(distance(e.a, e.b), unit);
    case 'room':
    case 'block':
    case 'furniture':
      return `${formatLength(e.width, unit, false)} × ${formatLength(e.depth, unit, false)}`;
    default:
      return '';
  }
}

const GROUPS: { title: string; types: DesignElement['type'][]; open: boolean }[] = [
  { title: 'Ruimtes', types: ['area', 'room'], open: true },
  { title: 'Muren', types: ['wall'], open: false },
  { title: 'Ramen en deuren', types: ['opening'], open: false },
  { title: 'Meubels en producten', types: ['furniture', 'block'], open: true },
  { title: 'Maatlijnen en hulplijnen', types: ['dimension', 'guide'], open: false },
];

function ElementGroups() {
  const elements = useProjectStore((s) => s.project.elements);
  const unit = useProjectStore((s) => s.project.settings.displayUnit);
  const floor = useActiveFloor();
  const selectedId = useUiStore((s) => s.selectedId);
  const select = useUiStore((s) => s.select);
  const [open, setOpen] = useState<Record<string, boolean>>(() => Object.fromEntries(GROUPS.map((g) => [g.title, g.open])));
  const onFloor = elements.filter((e) => e.floorId === floor.id);

  if (onFloor.length === 0) {
    return <div className="empty-note">Deze verdieping is nog leeg. Teken muren, importeer een FML-bestand of voeg een onderlegger toe.</div>;
  }

  return (
    <>
      {GROUPS.map((group) => {
        const items = onFloor.filter((e) => group.types.includes(e.type));
        if (items.length === 0) return null;
        const isOpen = open[group.title] || items.some((e) => e.id === selectedId);
        return (
          <div key={group.title} className="list-group">
            <button type="button" className="list-group-header" onClick={() => setOpen({ ...open, [group.title]: !isOpen })} aria-expanded={isOpen}>
              {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              {group.title}
              <span className="count">{items.length}</span>
            </button>
            {isOpen && (
              <ul className="element-list">
                {items.map((e) => (
                  <li key={e.id}>
                    <button type="button" aria-selected={selectedId === e.id} onClick={() => select(e.id)}>
                      {e.type === 'area' || e.type === 'room' ? <SquareDashed size={14} /> : e.type === 'block' ? <Package size={14} /> : e.type === 'opening' ? <DoorOpen size={14} /> : e.type === 'wall' ? <Square size={14} /> : <Ruler size={14} />}
                      <span className="name">{e.name}</span>
                      <span className="meta">{describe(e, unit)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </>
  );
}

function UnderlayList() {
  const underlays = useProjectStore((s) => s.project.underlays);
  const update = useProjectStore((s) => s.updateUnderlay);
  const floor = useActiveFloor();
  const selectedId = useUiStore((s) => s.selectedId);
  const select = useUiStore((s) => s.select);
  const setDialog = useUiStore((s) => s.setDialog);
  const list = underlays.filter((u) => u.floorId === floor.id);

  return (
    <div className="section">
      <h3 className="section-title">
        Onderleggers
        <InfoTip position="right" text="Een plattegrond (PNG, JPG of PDF) als schaalvaste achtergrond om over te tekenen. Kalibreer met twee punten en een bekende maat." />
      </h3>
      {list.map((u) => (
        <div key={u.id} className={`underlay-row${selectedId === u.id ? ' selected' : ''}`}>
          <button type="button" className="grow" onClick={() => select(u.id)}>
            <span className="name">{u.name}</span>
            <span className="meta">{u.calibrated ? 'gekalibreerd' : 'niet gekalibreerd'}</span>
          </button>
          <IconButton tip={u.visible ? 'Verbergen' : 'Tonen'} tipPos="left" onClick={() => update(u.id, { visible: !u.visible }, u.visible ? 'Onderlegger verbergen' : 'Onderlegger tonen')}>
            {u.visible ? <Eye size={14} /> : <EyeOff size={14} />}
          </IconButton>
          <IconButton tip={u.locked ? 'Ontgrendelen' : 'Vergrendelen\nDan kun je er niet per ongeluk aan schuiven'} tipPos="left" pressed={u.locked} onClick={() => update(u.id, { locked: !u.locked }, u.locked ? 'Onderlegger ontgrendelen' : 'Onderlegger vergrendelen')}>
            {u.locked ? <Lock size={14} /> : <Unlock size={14} />}
          </IconButton>
        </div>
      ))}
      <div className="button-row">
        <button type="button" className="btn small" onClick={() => setDialog('underlay')}>
          <ImagePlus size={14} /> Toevoegen
        </button>
        {list.length > 0 && (
          <button
            type="button"
            className="btn small"
            data-tip={'Kalibreren\nKlik twee punten waarvan je de afstand kent'}
            onClick={() => {
              useDrawStore.getState().reset();
              useUiStore.getState().setTool('calibrate');
            }}
          >
            <Scaling size={14} /> Kalibreren
          </button>
        )}
      </div>
    </div>
  );
}

function WallSettings() {
  const thickness = useUiStore((s) => s.wallThickness);
  const height = useUiStore((s) => s.wallHeight);
  const setDefaults = useUiStore((s) => s.setWallDefaults);
  return (
    <div className="section">
      <h3 className="section-title">
        Nieuwe muren
        <InfoTip position="right" text="Dikte en hoogte voor muren die je tekent. Bestaande muren pas je aan in het eigenschappenpaneel." />
      </h3>
      <div className="field-row">
        <label>Dikte</label>
        <LengthInput ariaLabel="Dikte nieuwe muren" value={thickness} min={0.02} max={1} onCommit={(t) => setDefaults({ thickness: t })} />
      </div>
      <div className="field-row">
        <label>Hoogte</label>
        <LengthInput ariaLabel="Hoogte nieuwe muren" value={height} min={0.1} max={20} onCommit={(h) => setDefaults({ height: h })} />
      </div>
    </div>
  );
}

export function ToolPanel() {
  const workspace = useUiStore((s) => s.workspace);
  const collapsed = useUiStore((s) => s.leftCollapsed);
  const toggle = useUiStore((s) => s.toggleLeft);
  const planned = PLANNED[workspace];

  return (
    <aside className={`panel left${collapsed ? ' collapsed' : ''}`} aria-label="Gereedschappen">
      <div className="panel-header">
        {!collapsed && <span>Gereedschappen</span>}
        <IconButton tip={collapsed ? 'Paneel uitklappen' : 'Paneel inklappen'} tipPos="right" onClick={toggle}>
          {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
        </IconButton>
      </div>

      {!collapsed && (
        <div className="panel-body">
          {planned ? (
            <div className="section">
              <h3 className="section-title">{planned.title}</h3>
              <div className="empty-note">
                Dit onderdeel komt in een volgende fase.
                <ul className="planned-list">
                  {planned.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>
          ) : workspace === 'bouwen' ? (
            <>
              <div className="section">
                <h3 className="section-title">
                  Bouwen
                  <InfoTip position="right" text="Muren sluiten automatisch op elkaar aan als hun punten samenvallen. Snapping helpt je precies op eindpunten, hoeken en muren te klikken." />
                </h3>
                <ToolGrid tools={[...COMMON, ...BUILD]} />
                <button
                  type="button"
                  className="btn small wide"
                  data-tip={'Ruimtes maken uit muren\nMaakt een vloer voor iedere gesloten ruimte die nog geen vloer heeft'}
                  data-tip-pos="right"
                  onClick={() => {
                    const n = createRoomsFromWalls();
                    useStatusStore.getState().setMessage(n ? `${n} ruimte(s) gemaakt` : 'Geen nieuwe gesloten ruimtes gevonden');
                  }}
                >
                  <Wand2 size={14} /> Ruimtes maken uit muren
                </button>
              </div>
              <WallSettings />
              <UnderlayList />
              <div className="section">
                <h3 className="section-title">Op deze verdieping</h3>
                <ElementGroups />
              </div>
            </>
          ) : workspace === 'verlichting' ? (
            <>
              <div className="section">
                <ToolGrid tools={COMMON} />
              </div>
              <LightingPanel />
            </>
          ) : workspace === 'project' ? (
            <ProjectNav />
          ) : workspace === 'visualiseren' ? (
            <VisualizePanel />
          ) : workspace === 'producten' ? (
            <LibraryPanel />
          ) : workspace === 'materialen' ? (
            <>
              <div className="section">
                <h3 className="section-title">
                  Materialen
                  <InfoTip position="right" text="Selecteer een wandzijde, vloer of meubelonderdeel en kies rechts een materiaal, of sleep een materiaal uit de bibliotheek op een oppervlak. In 3D kies je met een klik op een meubel het onderdeel onder de muis." />
                </h3>
                <ToolGrid tools={COMMON} />
              </div>
              <MaterialLibraryPanel />
            </>
          ) : (
            <>
              <div className="section">
                <h3 className="section-title">
                  Inrichten
                  <InfoTip position="right" text="Plaats producten uit je bibliotheek: klik op de plaatsknop van een product en daarna in de woning, of sleep het product naar de werkruimte." />
                </h3>
                <ToolGrid tools={COMMON} />
              </div>
              <LibraryPanel />
              <div className="section">
                <h3 className="section-title">
                  <LayoutPanelTop size={12} /> Op deze verdieping
                </h3>
                <ElementGroups />
              </div>
            </>
          )}
        </div>
      )}
    </aside>
  );
}
