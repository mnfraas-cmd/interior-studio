import { useVisualStore } from '../store/visualStore';
import { useRenderStore } from '../store/renderStore';
import { useEffect } from 'react';
import { useCustomEditorStore } from '../store/customEditorStore';
import { useConfirmStore } from '../store/confirmStore';
import { useDrawStore } from '../store/drawStore';
import { useLibraryStore } from '../store/libraryStore';
import { saveCurrentProject } from '../store/projectActions';
import { useProjectStore } from '../store/projectStore';
import { useUiStore, type Tool } from '../store/uiStore';
import { applyTypedLength, finishArea } from '../viewport/toolActions';
import { getViewportApi } from '../viewport/viewportApi';

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

const TOOL_KEYS: Record<string, Tool> = { v: 'select', h: 'pan', w: 'wall', r: 'rect', d: 'door', a: 'area', m: 'dimension' };

/** Sneltoetsen. ⌘ op de Mac, Ctrl op Windows en Linux. */
export function useKeyboardShortcuts() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      const project = useProjectStore.getState();
      const ui = useUiStore.getState();
      const draw = useDrawStore.getState();

      if (useConfirmStore.getState().request) return;
      // De maatwerkeditor heeft een eigen ongedaan maken; sneltoetsen van de werkruimte staan dan uit.
      if (useCustomEditorStore.getState().session || useCustomEditorStore.getState().chooser) return;
      // De moodboard-editor heeft eigen sneltoetsen (ongedaan maken, verwijderen…).
      if (useUiStore.getState().openBoardId) return;
      if (mod && key === 's') {
        event.preventDefault();
        void saveCurrentProject();
        return;
      }
      if (ui.dialog || useLibraryStore.getState().editing || isTyping(event.target)) return;
      // Onderdeel Project: ⌥1–8 wisselt van pagina; alleen ongedaan maken/opnieuw werkt verder.
      if (event.altKey && /^Digit[1-8]$/.test(event.code)) {
        event.preventDefault();
        const pages = ['varianten', 'vergelijken', 'moodboards', 'paletten', 'producten', 'budget', 'boodschappen', 'presentatie'] as const;
        ui.setProjectPage(pages[Number(event.code.slice(5)) - 1]);
        return;
      }
      if (ui.workspace === 'project' && !(mod && (key === 'z' || key === 'y'))) return;
      // Tijdens rondlopen zijn de lettertoetsen voor lopen; Esc stopt het rondlopen (zie WalkView).
      if (useVisualStore.getState().navigation === 'walk') return;
      if (useRenderStore.getState().status === 'rendering') return;
      if (ui.tool === 'calibrate' && draw.calibration.length >= 2) return;

      // Tijdens het tekenen: maat typen, Enter, Backspace, Esc.
      const drawing = draw.points.length > 0 && ['wall', 'dimension', 'area'].includes(ui.tool);
      if (drawing && !mod) {
        if (/^[0-9]$/.test(event.key) || event.key === ',' || event.key === '.') {
          event.preventDefault();
          draw.setTyped(draw.typed + event.key);
          return;
        }
        if (key === 'backspace' && draw.typed) {
          event.preventDefault();
          draw.setTyped(draw.typed.slice(0, -1));
          return;
        }
        if (key === 'enter') {
          event.preventDefault();
          if (!applyTypedLength()) {
            if (ui.tool === 'area') finishArea();
            else draw.reset();
          }
          return;
        }
      }

      if (key === 'escape' && ui.tool === 'place') {
        ui.startPlacing(null);
        return;
      }
      if (key === 'escape' && ui.tool === 'paint') {
        ui.startPainting(null);
        return;
      }
      if (key === 'escape' && ui.viewMode === 'wall') {
        ui.closeWallView();
        return;
      }
      if ((event.key === '[' || event.key === ']') && ui.selectedId) {
        const f = project.project.elements.find((e) => e.id === ui.selectedId);
        if (f?.type === 'furniture') {
          event.preventDefault();
          const step = (event.shiftKey ? Math.PI / 12 : Math.PI / 2) * (event.key === ']' ? -1 : 1);
          project.updateElement(f.id, { rotation: f.rotation + step }, `${f.name}: draaien`);
          return;
        }
      }
      if (key === 'escape') {
        if (draw.points.length || draw.calibration.length) {
          if (ui.tool === 'area' && draw.points.length >= 3) finishArea();
          else draw.reset();
        } else if (ui.tool !== 'select') ui.setTool('select');
        else ui.select(null);
        return;
      }

      if (mod && key === 'z') {
        event.preventDefault();
        draw.reset();
        if (event.shiftKey) project.redo();
        else project.undo();
        return;
      }
      if (mod && key === 'y') {
        event.preventDefault();
        project.redo();
        return;
      }
      if (mod && key === 'd' && ui.selectedId) {
        event.preventDefault();
        ui.select(project.duplicateElement(ui.selectedId));
        return;
      }
      if (mod) return;

      if ((key === 'delete' || key === 'backspace') && ui.selectedId) {
        event.preventDefault();
        if (project.project.underlays.some((u) => u.id === ui.selectedId)) project.removeUnderlay(ui.selectedId);
        else project.removeElement(ui.selectedId);
        ui.select(null);
      } else if (TOOL_KEYS[key] && ui.workspace === 'bouwen') {
        draw.reset();
        ui.setTool(TOOL_KEYS[key]);
      } else if (key === 'v' || key === 'h') {
        ui.setTool(TOOL_KEYS[key]);
      } else if (key === 'f') {
        getViewportApi()?.fitToContent();
      } else if (key === '2') {
        ui.setViewMode('2d');
      } else if (key === '3') {
        ui.setViewMode('3d');
      } else if (key === '4') {
        const el = project.project.elements.find((e) => e.id === ui.selectedId);
        if (el?.type === 'wall') ui.openWallView(el.id, ui.selectedFace ?? 'left');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
