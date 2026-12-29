import { useEffect } from 'react';
import { restoreLastProject, startAutosave } from './store/projectActions';
import { selectIsDirty, useProjectStore } from './store/projectStore';
import { BottomBar } from './ui/BottomBar';
import { CalibrationDialog } from './ui/CalibrationDialog';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { FmlImportDialog } from './ui/FmlImportDialog';
import { NewProjectDialog } from './ui/NewProjectDialog';
import { ProjectDialog } from './ui/ProjectDialog';
import { PropertiesPanel } from './ui/PropertiesPanel';
import { ToolPanel } from './ui/ToolPanel';
import { TopBar } from './ui/TopBar';
import { UnderlayDialog } from './ui/UnderlayDialog';
import { useKeyboardShortcuts } from './ui/useKeyboardShortcuts';
import { ViewToolbar } from './ui/ViewToolbar';
import { ProductEditorDialog } from './ui/product/ProductEditorDialog';
import { PRODUCT_DRAG_TYPE } from './ui/LibraryPanel';
import { useLibraryStore } from './store/libraryStore';
import { getViewportApi } from './viewport/viewportApi';
import { placeProductAt } from './viewport/toolActions';
import { designMaterials } from './ui/custom/customActions';
import { useStatusStore } from './store/projectActions';
import { Viewport } from './viewport/Viewport';
import { WallView } from './viewport/WallView';
import { useUiStore } from './store/uiStore';
import { useMaterialStore } from './store/materialStore';
import { MATERIAL_DRAG_TYPE, applyMaterialTo } from './ui/materialActions';
import { MaterialEditorDialog } from './ui/material/MaterialEditorDialog';
import { TextureEditorDialog } from './ui/material/TextureEditorDialog';
import { CalculatorDialog } from './ui/material/CalculatorDialog';
import { FloorWizardDialog } from './ui/material/FloorWizardDialog';
import { ApplyFloorDialog } from './ui/material/ApplyFloorDialog';
import { WallpaperWizardDialog } from './ui/material/WallpaperWizardDialog';
import { RenderDialog } from './ui/visual/RenderDialog';
import { useCollectionStore } from './store/collectionStore';
import { ProjectPages } from './ui/project/ProjectPages';
import { MoodboardEditor } from './ui/project/MoodboardEditor';
import { CopyToVariantsDialog } from './ui/project/CopyToVariantsDialog';
import { ReplaceProductDialog } from './ui/project/ReplaceProductDialog';
import { AiSettingsDialog } from './ui/ai/AiSettingsDialog';
import { ConsentDialog } from './ui/ai/consent';
import { ProductStudioDialog } from './ui/ai/ProductStudioDialog';
import { MaterialStudioDialog } from './ui/ai/MaterialStudioDialog';
import { VisualiseDialog } from './ui/ai/VisualiseDialog';
import { AiHelpDialog } from './ui/ai/AiHelpDialog';
import { StorageDialog } from './ui/cloud/StorageDialog';
import { ReloginOverlay } from './ui/cloud/ReloginOverlay';
import { CustomEditorDialog } from './ui/custom/CustomEditorDialog';
import { CustomChooser } from './ui/custom/CustomChooser';
import { useRef } from 'react';

export function App() {
  useKeyboardShortcuts();
  const viewMode = useUiStore((s) => s.viewMode);
  const pointer = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    void restoreLastProject();
    void useLibraryStore.getState().load();
    void useMaterialStore.getState().load();
    void useCollectionStore.getState().load();
    const stopAutosave = startAutosave();
    const warn = (event: BeforeUnloadEvent) => {
      const state = useProjectStore.getState();
      if (selectIsDirty(state) && state.past.length > 0) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      stopAutosave();
      window.removeEventListener('beforeunload', warn);
    };
  }, []);

  return (
    <div className="app">
      <TopBar />
      <div className="workspace">
        <ToolPanel />
        <main
          className="viewport"
          aria-label="Ontwerpwerkruimte"
          onPointerDown={(e) => {
            pointer.current = { x: e.clientX, y: e.clientY };
            const ui = useUiStore.getState();
            // In Materialen: een klik op een meubel kiest het onderdeel onder de muis.
            if (ui.workspace === 'materialen' && ui.tool === 'select' && ui.viewMode === '3d' && e.button === 0) {
              const hit = getViewportApi()?.pickSurface(e.clientX, e.clientY);
              if (hit?.kind === 'slot') ui.selectSlot(hit.furnitureId, hit.slot);
            }
          }}
          onPointerUp={(e) => {
            const ui = useUiStore.getState();
            const start = pointer.current;
            pointer.current = null;
            if (ui.tool !== 'paint' || !ui.paintMaterialId || e.button !== 0 || !start) return;
            if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5) return;
            const target = getViewportApi()?.pickSurface(e.clientX, e.clientY);
            if (target) applyMaterialTo(ui.paintMaterialId, target);
            else useStatusStore.getState().setMessage('Klik op een wandzijde, vloer, plafond, maatwerkobject of meubelonderdeel.');
          }}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes(MATERIAL_DRAG_TYPE)) {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
              return;
            }
            if (e.dataTransfer.types.includes(PRODUCT_DRAG_TYPE)) {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
            }
          }}
          onDrop={(e) => {
            const materialId = e.dataTransfer.getData(MATERIAL_DRAG_TYPE);
            if (materialId) {
              e.preventDefault();
              const ui = useUiStore.getState();
              const target = ui.viewMode === 'wall' && ui.wallView ? { kind: 'wall' as const, ...ui.wallView } : getViewportApi()?.pickSurface(e.clientX, e.clientY);
              if (target) applyMaterialTo(materialId, target);
              else useStatusStore.getState().setMessage('Laat het materiaal los boven een wandzijde, vloer, plafond, maatwerkobject of meubelonderdeel.');
              return;
            }
            const id = e.dataTransfer.getData(PRODUCT_DRAG_TYPE);
            if (!id) return;
            e.preventDefault();
            const product = useLibraryStore.getState().products.find((p) => p.id === id);
            const point = getViewportApi()?.screenToFloor(e.clientX, e.clientY);
            if (product && point && placeProductAt(product, point, designMaterials(product))) useStatusStore.getState().setMessage(`“${product.name}” geplaatst.`);
          }}
        >
          {viewMode === 'wall' ? <WallView /> : <Viewport />}
          {viewMode !== 'wall' && <ViewToolbar />}
          <ProjectPagesSlot />
        </main>
        <PropertiesSlot />
      </div>
      <BottomBar />
      <ProjectDialog />
      <NewProjectDialog />
      <FmlImportDialog />
      <UnderlayDialog />
      <CalibrationDialog />
      <ProductEditorDialog />
      <MaterialEditorDialog />
      <TextureEditorDialog />
      <CalculatorDialog />
      <FloorWizardDialog />
      <ApplyFloorDialog />
      <WallpaperWizardDialog />
      <RenderDialog />
      <MoodboardEditor />
      <CopyToVariantsDialog />
      <ReplaceProductDialog />
      <AiSettingsDialog />
      <ProductStudioDialog />
      <MaterialStudioDialog />
      <VisualiseDialog />
      <AiHelpDialog />
      <StorageDialog />
      <ConsentDialog />
      <ReloginOverlay />
      <CustomChooser />
      <CustomEditorDialog />
      <ConfirmDialog />
    </div>
  );
}

/**
 * Eigen abonnement op het werkgebied, zodat App (en dus de 3D-canvas) niet opnieuw rendert bij
 * het wisselen van werkgebied: een nieuwe render van <Canvas> zet de schaduwinstelling van de
 * renderer terug, waardoor de realistische weergave een verouderde zonneschaduw kon tonen.
 */
function ProjectPagesSlot() {
  const workspace = useUiStore((s) => s.workspace);
  return workspace === 'project' ? <ProjectPages /> : null;
}

function PropertiesSlot() {
  const workspace = useUiStore((s) => s.workspace);
  return workspace === 'project' ? null : <PropertiesPanel />;
}
