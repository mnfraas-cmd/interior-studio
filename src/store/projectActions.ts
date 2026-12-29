import { create } from 'zustand';
import { createId } from '../core/ids';
import { deleteProject, listProjects, loadProject, saveProject } from '../persistence/db';
import { ApiError, cloudSaveProject, ConflictError } from '../persistence/cloud';
import { storeAsset } from '../persistence/assetCache';
import { buildPackage, downloadBlob, PACKAGE_EXTENSION, readProjectFile, safeFileName } from '../persistence/fileExport';
import type { Project } from '../model/types';
import { askConfirm } from './confirmStore';
import { selectIsDirty, useProjectStore } from './projectStore';
import { useUiStore } from './uiStore';

/**
 * Projectacties: opslaan (handmatig en automatisch), openen, nieuw, export en import.
 *
 * Opslaan zonder verlies: we onthouden de revisie op het moment dat het opslaan
 * begint. Alleen die revisie wordt als opgeslagen gemarkeerd. Wijzigingen die
 * tijdens het opslaan binnenkomen, blijven 'niet opgeslagen' en worden direct
 * daarna in een nieuwe opslagronde meegenomen.
 */

interface StatusState {
  saving: boolean;
  error: string | null;
  message: string | null;
  lastAuto: boolean;
  setSaving: (saving: boolean) => void;
  setError: (error: string | null) => void;
  setMessage: (message: string | null) => void;
}

export const useStatusStore = create<StatusState>()((set) => ({
  saving: false,
  error: null,
  message: null,
  lastAuto: false,
  setSaving: (saving) => set({ saving }),
  setError: (error) => set({ error }),
  setMessage: (message) => set({ message }),
}));

let saveInFlight: Promise<void> | null = null;
let saveAgain = false;

async function confirmDiscard(): Promise<boolean> {
  const state = useProjectStore.getState();
  if (!selectIsDirty(state) || (state.past.length === 0 && state.lastSavedAt === null)) return true;
  return askConfirm({
    title: 'Niet-opgeslagen wijzigingen',
    message: 'Je huidige project heeft wijzigingen die nog niet zijn opgeslagen. Doorgaan zonder op te slaan?',
    confirmLabel: 'Doorgaan',
    danger: true,
  });
}

function activate(project: Project, saved: boolean) {
  useProjectStore.getState().loadProject(project, { saved });
  const ui = useUiStore.getState();
  ui.select(null);
  ui.setTool('select');
  ui.setActiveFloor(project.floors[0].id);
}

/** Slaat het huidige project op. Veilig om vaak aan te roepen: aanroepen tijdens het opslaan worden samengevoegd. */
export function saveCurrentProject(options: { auto?: boolean } = {}): Promise<void> {
  if (saveInFlight) {
    saveAgain = true;
    return saveInFlight;
  }
  saveInFlight = (async () => {
    const status = useStatusStore.getState();
    do {
      saveAgain = false;
      const { project, revision } = useProjectStore.getState();
      status.setSaving(true);
      try {
        const savedAt = await saveProject(project);
        useProjectStore.getState().markSaved(savedAt, revision);
        useStatusStore.setState({ error: null, lastAuto: !!options.auto });
      } catch (error) {
        if (error instanceof ConflictError) {
          // Fase 9: intussen op een ander apparaat opgeslagen. Niets gaat verloren: de server bewaart
          // de andere versie in de versiegeschiedenis als je hier overschrijft.
          const when = error.serverUpdatedAt ? new Date(error.serverUpdatedAt).toLocaleString('nl-NL') : 'zojuist';
          const keepMine = await askConfirm({
            title: 'Project gewijzigd op een ander apparaat',
            message: `Dit project is ${when} op een ander apparaat opgeslagen. Kies “Mijn versie bewaren” om je wijzigingen hier op te slaan (de andere versie blijft in de versiegeschiedenis), of “Andere versie openen” om verder te gaan met de nieuwste versie.`,
            confirmLabel: 'Mijn versie bewaren',
            cancelLabel: 'Andere versie openen',
          });
          if (keepMine) {
            try {
              const savedAt = await cloudSaveProject(structuredClone(project), { force: true });
              useProjectStore.getState().markSaved(savedAt, revision);
              useStatusStore.setState({ error: null, lastAuto: !!options.auto });
            } catch (e2) {
              status.setError(e2 instanceof Error ? e2.message : 'Opslaan mislukt');
            }
          } else {
            const loaded = await loadProject(project.id);
            if (loaded) activate(loaded.project, true);
          }
          saveAgain = false;
        } else {
          console.error(error);
          status.setError(
            error instanceof ApiError
              ? error.status === 401
                ? 'Niet opgeslagen: log opnieuw in'
                : error.status === 0
                  ? 'Niet opgeslagen: geen verbinding'
                  : `Opslaan mislukt: ${error.message}`
              : error instanceof Error && /niet beschikbaar/.test(error.message)
                ? 'Lokale opslag niet beschikbaar'
                : 'Opslaan mislukt',
          );
          saveAgain = false;
        }
      }
      // Is er tijdens het opslaan iets veranderd? Dan meteen nog een ronde.
      const after = useProjectStore.getState();
      if (after.revision !== after.savedRevision && options.auto && !useStatusStore.getState().error) saveAgain = true;
    } while (saveAgain);
    useStatusStore.getState().setSaving(false);
  })().finally(() => {
    saveInFlight = null;
  });
  return saveInFlight;
}

let autosaveTimer: ReturnType<typeof setTimeout> | null = null;

/** Start automatisch opslaan: kort na iedere wijziging, niet tijdens het slepen. */
export function startAutosave(delayMs = 1200): () => void {
  const unsubscribe = useProjectStore.subscribe((state, prev) => {
    if (state.revision === prev.revision) return;
    if (!state.project.settings.autosave) return;
    if (autosaveTimer) clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(function tick() {
      const s = useProjectStore.getState();
      if (s.transientStart) {
        autosaveTimer = setTimeout(tick, delayMs);
        return;
      }
      if (s.revision !== s.savedRevision) void saveCurrentProject({ auto: true });
    }, delayMs);
  });
  return () => {
    unsubscribe();
    if (autosaveTimer) clearTimeout(autosaveTimer);
  };
}

export async function startNewProject(options: { withTestRoom?: boolean } = {}): Promise<boolean> {
  if (!(await confirmDiscard())) return false;
  useProjectStore.getState().newProject(options);
  activate(useProjectStore.getState().project, false);
  return true;
}

/** Vervangt het huidige project door een volledig nieuw project (bijvoorbeeld na een import). */
export async function openNewProject(project: Project): Promise<boolean> {
  if (!(await confirmDiscard())) return false;
  activate(project, false);
  return true;
}

export async function openStoredProject(id: string): Promise<{ ok: boolean; warnings: string[] }> {
  if (!(await confirmDiscard())) return { ok: false, warnings: [] };
  const loaded = await loadProject(id);
  if (!loaded) return { ok: false, warnings: [] };
  activate(loaded.project, true);
  return { ok: true, warnings: loaded.warnings };
}

/** Importeert een projectbestand (.istudio of .istudio.json) inclusief bijbehorende bestanden. */
export async function importProjectFile(file: File): Promise<string[]> {
  const imported = await readProjectFile(file);
  if (!(await confirmDiscard())) return [];
  for (const asset of imported.assets) {
    await storeAsset({
      id: asset.id,
      projectId: imported.project.id,
      kind: asset.kind as never,
      mimeType: asset.mimeType,
      name: asset.name,
      blob: asset.blob,
      createdAt: new Date().toISOString(),
    });
  }
  activate(imported.project, false);
  return imported.warnings;
}

export async function exportCurrentProject(): Promise<void> {
  const project = useProjectStore.getState().project;
  const { data, missing } = await buildPackage(project);
  downloadBlob(new Blob([data], { type: 'application/zip' }), `${safeFileName(project.name)}${PACKAGE_EXTENSION}`);
  useStatusStore.getState().setMessage(
    missing.length ? `Geëxporteerd, maar ${missing.length} bestand(en) ontbraken: ${missing.join(', ')}` : null,
  );
}

export { createId, deleteProject, listProjects };

/** Opent bij het starten het meest recent opgeslagen project, als dat er is. */
export async function restoreLastProject(): Promise<void> {
  try {
    const [latest] = await listProjects();
    if (!latest) return;
    const loaded = await loadProject(latest.id);
    if (loaded) activate(loaded.project, true);
  } catch (error) {
    console.warn('Kon het laatste project niet openen', error);
  }
}
