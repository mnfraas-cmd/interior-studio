import { useEffect, useRef, useState } from 'react';
import { FileUp, FolderOpen, Trash2 } from 'lucide-react';
import type { ProjectSummary } from '../persistence/db';
import { askConfirm } from '../store/confirmStore';
import { deleteProject, importProjectFile, listProjects, openStoredProject, useStatusStore } from '../store/projectActions';
import { useProjectStore } from '../store/projectStore';
import { useUiStore } from '../store/uiStore';
import { Dialog } from './Dialog';
import { IconButton } from './IconButton';

export function ProjectDialog() {
  const open = useUiStore((s) => s.dialog === 'open');
  const setDialog = useUiStore((s) => s.setDialog);
  const currentId = useProjectStore((s) => s.project.id);
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const refresh = () =>
    listProjects()
      .then(setProjects)
      .catch(() => {
        setProjects([]);
        setError('De lokale opslag is in deze browser niet beschikbaar. Je kunt wel een projectbestand importeren.');
      });

  useEffect(() => {
    if (!open) return;
    setError(null);
    void refresh();
  }, [open]);

  if (!open) return null;
  const close = () => setDialog(null);
  const report = (warnings: string[]) =>
    useStatusStore.getState().setMessage(warnings.length ? `Geopend met ${warnings.length} waarschuwing(en): ${warnings.slice(0, 3).join(' ')}` : null);

  const openProject = async (id: string) => {
    try {
      const result = await openStoredProject(id);
      if (result.ok) {
        report(result.warnings);
        close();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Openen mislukt.');
    }
  };

  const remove = async (project: ProjectSummary) => {
    const ok = await askConfirm({
      title: 'Project verwijderen',
      message: `“${project.name}” en de bijbehorende bestanden worden definitief uit deze browser verwijderd. Dit kun je niet ongedaan maken.`,
      confirmLabel: 'Verwijderen',
      danger: true,
    });
    if (!ok) return;
    await deleteProject(project.id, useProjectStore.getState().project.assets.map((a) => a.id));
    void refresh();
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      report(await importProjectFile(file));
      close();
    } catch (e) {
      const details = (e as { details?: string[] }).details;
      setError(`${e instanceof Error ? e.message : 'Dit bestand kon niet worden gelezen.'}${details?.length ? ' ' + details.join(' ') : ''}`);
    }
  };

  return (
    <Dialog
      title="Project openen"
      onClose={close}
      footer={
        <>
          <button type="button" className="btn" onClick={() => fileInput.current?.click()}>
            <FileUp size={14} /> Projectbestand importeren
          </button>
          <button type="button" className="btn" onClick={close}>Annuleren</button>
          <input ref={fileInput} type="file" accept=".istudio,.json,application/json,application/zip" hidden onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
        </>
      }
    >
      {error && <div className="dialog-error">{error}</div>}
      {projects === null && <div className="muted" style={{ padding: 10 }}>Laden…</div>}
      {projects?.length === 0 && !error && <div className="empty-note" style={{ margin: 6 }}>Nog geen opgeslagen projecten in deze browser.</div>}
      {projects?.map((p) => (
        <div key={p.id} className={`project-row${p.id === currentId ? ' current' : ''}`}>
          <FolderOpen size={16} />
          <div className="grow" onClick={() => void openProject(p.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && void openProject(p.id)}>
            <div className="name">{p.name}</div>
            <div className="date">Laatst opgeslagen {new Date(p.updatedAt).toLocaleString('nl-NL', { dateStyle: 'medium', timeStyle: 'short' })}</div>
          </div>
          <IconButton tip="Verwijderen" tipPos="left" variant="danger" onClick={() => void remove(p)}>
            <Trash2 size={14} />
          </IconButton>
        </div>
      ))}
    </Dialog>
  );
}
