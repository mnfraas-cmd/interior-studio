import { CloudCheck, TriangleAlert, Grid3x3, Magnet, Maximize, Minus, Move3d, Plus, Redo2, Undo2 } from 'lucide-react';
import { formatLength, type LengthUnit } from '../core/units';
import { selectCanRedo, selectCanUndo, useProjectStore } from '../store/projectStore';
import { useActiveFloor } from '../store/selectors';
import { useUiStore } from '../store/uiStore';
import { getViewportApi } from '../viewport/viewportApi';
import { IconButton } from './IconButton';

const GRID_OPTIONS = [0.01, 0.05, 0.1, 0.25, 0.5, 1];
const UNITS: LengthUnit[] = ['mm', 'cm', 'm'];

export function BottomBar() {
  const undo = useProjectStore((s) => s.undo);
  const redo = useProjectStore((s) => s.redo);
  const canUndo = useProjectStore(selectCanUndo);
  const canRedo = useProjectStore(selectCanRedo);
  const undoLabel = useProjectStore((s) => s.past[s.past.length - 1]?.label);
  const redoLabel = useProjectStore((s) => s.future[0]?.label);
  const floors = useProjectStore((s) => s.project.floors);
  const addFloor = useProjectStore((s) => s.addFloor);
  const settings = useProjectStore((s) => s.project.settings);
  const updateSettings = useProjectStore((s) => s.updateSettings);

  const floor = useActiveFloor();
  const setActiveFloor = useUiStore((s) => s.setActiveFloor);
  const snapping = useUiStore((s) => s.snapping);
  const toggleSnapping = useUiStore((s) => s.toggleSnapping);
  const gridVisible = useUiStore((s) => s.gridVisible);
  const toggleGrid = useUiStore((s) => s.toggleGrid);
  const axesVisible = useUiStore((s) => s.axesVisible);
  const toggleAxes = useUiStore((s) => s.toggleAxes);
  const zoomPercent = useUiStore((s) => s.zoomPercent);
  const overlapWarnings = useUiStore((s) => s.overlapWarnings);
  const toggleOverlap = useUiStore((s) => s.toggleOverlapWarnings);

  const sortedFloors = [...floors].sort((a, b) => a.elevation - b.elevation);

  return (
    <footer className="bottombar">
      <div className="group">
        <IconButton tip={canUndo ? `Ongedaan maken  ⌘Z\n${undoLabel}` : 'Niets om ongedaan te maken'} tipPos="top" disabled={!canUndo} onClick={undo}>
          <Undo2 size={14} />
        </IconButton>
        <IconButton tip={canRedo ? `Opnieuw  ⇧⌘Z\n${redoLabel}` : 'Niets om opnieuw te doen'} tipPos="top" disabled={!canRedo} onClick={redo}>
          <Redo2 size={14} />
        </IconButton>
      </div>

      <div className="group">
        <span className="label">Verdieping</span>
        <select className="mini-select" aria-label="Verdieping" value={floor.id} onChange={(e) => setActiveFloor(e.target.value)}>
          {sortedFloors.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
        <IconButton
          tip={'Verdieping toevoegen\nBoven de hoogste verdieping'}
          tipPos="top"
          onClick={() => setActiveFloor(addFloor())}
        >
          <Plus size={14} />
        </IconButton>
      </div>

      <div className="group">
        <IconButton tip="Raster tonen of verbergen" tipPos="top" pressed={gridVisible} onClick={toggleGrid}>
          <Grid3x3 size={14} />
        </IconButton>
        <select
          className="mini-select"
          aria-label="Rastergrootte"
          data-tip="Rastergrootte, ook de stap voor snapping"
          data-tip-pos="top"
          value={settings.gridSize}
          onChange={(e) => updateSettings({ gridSize: Number(e.target.value) })}
        >
          {GRID_OPTIONS.map((size) => (
            <option key={size} value={size}>
              {formatLength(size, size < 1 ? 'cm' : 'm')}
            </option>
          ))}
        </select>
        <IconButton tip="XYZ-assen tonen of verbergen" tipPos="top" pressed={axesVisible} onClick={toggleAxes}>
          <Move3d size={14} />
        </IconButton>
      </div>

      <div className="group">
        <IconButton tip={'Snapping\nVerplaatsen in stappen van het raster'} tipPos="top" pressed={snapping} onClick={toggleSnapping} label="Snapping">
          <Magnet size={14} />
        </IconButton>
      </div>

      <div className="group">
        <IconButton
          tip={settings.autosave ? 'Automatisch opslaan staat aan\nWijzigingen worden kort na het bewerken bewaard' : 'Automatisch opslaan staat uit'}
          tipPos="top"
          pressed={settings.autosave}
          onClick={() => updateSettings({ autosave: !settings.autosave })}
          label="Autosave"
        >
          <CloudCheck size={14} />
        </IconButton>
      </div>

      <div className="group">
        <IconButton tip={'Overlap tonen\nRode omtrek als meubels elkaar of een muur raken'} tipPos="top" pressed={overlapWarnings} onClick={toggleOverlap} label="Overlap">
          <TriangleAlert size={14} />
        </IconButton>
      </div>

      <div className="spacer" />

      <div className="group">
        <span className="label">Eenheid</span>
        <div className="segmented" role="group" aria-label="Meeteenheid">
          {UNITS.map((unit) => (
            <button
              key={unit}
              type="button"
              aria-pressed={settings.displayUnit === unit}
              onClick={() => updateSettings({ displayUnit: unit })}
            >
              {unit}
            </button>
          ))}
        </div>
      </div>

      <div className="group">
        <IconButton tip="Uitzoomen" tipPos="top" onClick={() => getViewportApi()?.zoomBy(1 / 1.25)}>
          <Minus size={14} />
        </IconButton>
        <span className="zoom-value" aria-label="Zoomniveau">{zoomPercent}%</span>
        <IconButton tip="Inzoomen" tipPos="top" onClick={() => getViewportApi()?.zoomBy(1.25)}>
          <Plus size={14} />
        </IconButton>
        <IconButton tip={'Passend weergeven  F'} tipPos="left" onClick={() => getViewportApi()?.fitToContent()}>
          <Maximize size={14} />
        </IconButton>
      </div>
    </footer>
  );
}
