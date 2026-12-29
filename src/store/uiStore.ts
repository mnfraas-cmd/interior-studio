import { create } from 'zustand';
import type { Id, WallSide } from '../model/types';

export type Workspace = 'bouwen' | 'inrichten' | 'materialen' | 'verlichting' | 'visualiseren' | 'producten' | 'project';
export type ProjectPage = 'varianten' | 'vergelijken' | 'moodboards' | 'paletten' | 'producten' | 'budget' | 'boodschappen' | 'presentatie';
/** 'wall': orthografisch wandaanzicht van één wandzijde. */
export type ViewMode = '2d' | '3d' | 'wall';
export type Tool =
  | 'select'
  | 'pan'
  | 'wall'
  | 'rect'
  | 'door'
  | 'window'
  | 'passage'
  | 'area'
  | 'dimension'
  | 'calibrate'
  | 'place'
  /** Materiaal toepassen door op een oppervlak te klikken. */
  | 'paint';
/** 3D: alle muren volledig, voorliggende muren laag, of alle muren laag. */
export type WallDisplay = 'full' | 'cutaway' | 'low';
export type Dialog = 'open' | 'new' | 'fml' | 'underlay' | 'calculator' | 'render' | 'ai' | 'product-studio' | 'material-studio' | 'ai-help' | 'storage' | null;

interface UiState {
  workspace: Workspace;
  projectPage: ProjectPage;
  setProjectPage: (p: ProjectPage) => void;
  /** Geopend moodboard in de editor. */
  openBoardId: Id | null;
  setOpenBoard: (id: Id | null) => void;
  viewMode: ViewMode;
  tool: Tool;
  selectedId: Id | null;
  /** Geselecteerd wandvlak binnen de geselecteerde muur. */
  selectedFace: WallSide | null;
  activeFloorId: Id | null;
  snapping: boolean;
  gridVisible: boolean;
  axesVisible: boolean;
  zoomPercent: number;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  dialog: Dialog;
  dragging: boolean;
  wallDisplay: WallDisplay;
  /** Standaardmaten voor nieuwe muren, in meters. */
  wallThickness: number;
  wallHeight: number;
  /** Waarschuwen als meubels elkaar of een muur overlappen. */
  overlapWarnings: boolean;
  /** Product dat met het plaatsgereedschap wordt neergezet. */
  placingProductId: Id | null;
  /** Materiaal dat met het toepasgereedschap wordt aangebracht. */
  paintMaterialId: Id | null;
  /** Geselecteerd meubelonderdeel (materiaalslot) van het geselecteerde meubel. */
  selectedSlot: string | null;
  showCeilings: boolean;
  /** Wandzijde in het wandaanzicht, en de weergave om naar terug te keren. */
  wallView: { wallId: Id; side: WallSide } | null;
  previousViewMode: '2d' | '3d';

  setWorkspace: (w: Workspace) => void;
  setViewMode: (v: ViewMode) => void;
  setTool: (t: Tool) => void;
  select: (id: Id | null, face?: WallSide | null) => void;
  setActiveFloor: (id: Id) => void;
  toggleSnapping: () => void;
  toggleGrid: () => void;
  toggleAxes: () => void;
  setZoomPercent: (z: number) => void;
  toggleLeft: () => void;
  toggleRight: () => void;
  setDialog: (d: Dialog) => void;
  setDragging: (d: boolean) => void;
  setWallDisplay: (d: WallDisplay) => void;
  setWallDefaults: (p: { thickness?: number; height?: number }) => void;
  toggleOverlapWarnings: () => void;
  startPlacing: (productId: Id | null) => void;
  startPainting: (materialId: Id | null) => void;
  selectSlot: (furnitureId: Id, slot: string | null) => void;
  toggleCeilings: () => void;
  openWallView: (wallId: Id, side: WallSide) => void;
  closeWallView: () => void;
}

export const useUiStore = create<UiState>()((set) => ({
  workspace: 'bouwen',
  projectPage: 'varianten',
  setProjectPage: (projectPage) => set({ projectPage, workspace: 'project' }),
  openBoardId: null,
  setOpenBoard: (openBoardId) => set({ openBoardId }),
  viewMode: '2d',
  tool: 'select',
  selectedId: null,
  selectedFace: null,
  activeFloorId: null,
  snapping: true,
  gridVisible: true,
  axesVisible: true,
  zoomPercent: 100,
  leftCollapsed: false,
  rightCollapsed: false,
  dialog: null,
  dragging: false,
  wallDisplay: 'cutaway',
  wallThickness: 0.1,
  wallHeight: 2.6,
  overlapWarnings: true,
  placingProductId: null,
  paintMaterialId: null,
  selectedSlot: null,
  showCeilings: false,
  wallView: null,
  previousViewMode: '2d',

  setWorkspace: (workspace) => set({ workspace, tool: 'select', placingProductId: null, paintMaterialId: null }),
  setViewMode: (viewMode) =>
    set((s) => (viewMode === 'wall' && !s.wallView ? {} : { viewMode, previousViewMode: s.viewMode === 'wall' ? s.previousViewMode : (s.viewMode as '2d' | '3d') })),
  setTool: (tool) =>
    set((s) => ({ tool, placingProductId: tool === 'place' ? s.placingProductId : null, paintMaterialId: tool === 'paint' ? s.paintMaterialId : null })),
  select: (selectedId, face = null) => set({ selectedId, selectedFace: selectedId ? face : null, selectedSlot: null }),
  setActiveFloor: (activeFloorId) => set({ activeFloorId, selectedId: null, selectedFace: null }),
  toggleSnapping: () => set((s) => ({ snapping: !s.snapping })),
  toggleGrid: () => set((s) => ({ gridVisible: !s.gridVisible })),
  toggleAxes: () => set((s) => ({ axesVisible: !s.axesVisible })),
  setZoomPercent: (zoomPercent) => set({ zoomPercent }),
  toggleLeft: () => set((s) => ({ leftCollapsed: !s.leftCollapsed })),
  toggleRight: () => set((s) => ({ rightCollapsed: !s.rightCollapsed })),
  setDialog: (dialog) => set({ dialog }),
  setDragging: (dragging) => set({ dragging }),
  setWallDisplay: (wallDisplay) => set({ wallDisplay }),
  setWallDefaults: ({ thickness, height }) =>
    set((s) => ({ wallThickness: thickness ?? s.wallThickness, wallHeight: height ?? s.wallHeight })),
  toggleOverlapWarnings: () => set((s) => ({ overlapWarnings: !s.overlapWarnings })),
  startPlacing: (placingProductId) => set({ placingProductId, paintMaterialId: null, tool: placingProductId ? 'place' : 'select' }),
  startPainting: (paintMaterialId) => set({ paintMaterialId, placingProductId: null, tool: paintMaterialId ? 'paint' : 'select' }),
  selectSlot: (furnitureId, selectedSlot) => set({ selectedId: furnitureId, selectedFace: null, selectedSlot }),
  toggleCeilings: () => set((s) => ({ showCeilings: !s.showCeilings })),
  openWallView: (wallId, side) =>
    set((s) => ({
      wallView: { wallId, side },
      selectedId: wallId,
      selectedFace: side,
      previousViewMode: s.viewMode === 'wall' ? s.previousViewMode : (s.viewMode as '2d' | '3d'),
      viewMode: 'wall',
    })),
  closeWallView: () => set((s) => ({ viewMode: s.previousViewMode })),
}));
