import { useEffect, useState } from 'react';
import { Box, ClipboardList, Layers3, Download, FileInput, FilePlus2, FolderOpen, Hammer, Images, Lamp, Palette, Save, Sofa, Tags , Sparkles, Wand2, UserRound, Archive } from 'lucide-react';
import { isCloud } from '../persistence/cloud';
import { useSessionStore } from './cloud/sessionStore';
import { selectIsDirty, useProjectStore } from '../store/projectStore';
import { exportCurrentProject, saveCurrentProject, useStatusStore } from '../store/projectActions';
import { useUiStore, type Workspace } from '../store/uiStore';
import { IconButton } from './IconButton';

const NAV: { id: Workspace; label: string; icon: typeof Hammer }[] = [
  { id: 'bouwen', label: 'Bouwen', icon: Hammer },
  { id: 'inrichten', label: 'Inrichten', icon: Sofa },
  { id: 'materialen', label: 'Materialen', icon: Palette },
  { id: 'verlichting', label: 'Verlichting', icon: Lamp },
  { id: 'visualiseren', label: 'Visualiseren', icon: Images },
  { id: 'producten', label: 'Producten', icon: Tags },
  { id: 'project', label: 'Project', icon: ClipboardList },
];

/** Altijd zichtbaar: in welke ontwerpvariant werk je, en direct wisselen. */
function VariantSwitcher() {
  const variants = useProjectStore((s) => s.project.variants);
  const active = useProjectStore((s) => s.project.activeVariantId);
  return (
    <label className="variant-switch" data-tip={'Ontwerpvariant\nWisselen bewaart alles automatisch; wijzigingen blijven in hun eigen variant'} data-tip-pos="bottom">
      <Layers3 size={13} />
      <select
        aria-label="Ontwerpvariant"
        value={active}
        onChange={(e) => {
          if (e.target.value === '__beheer') useUiStore.getState().setProjectPage('varianten');
          else useProjectStore.getState().switchVariant(e.target.value);
        }}
      >
        {variants.map((v) => (
          <option key={v.id} value={v.id}>
            {v.name}
            {v.final ? ' ★' : ''}
          </option>
        ))}
        <option value="__beheer">Varianten beheren…</option>
      </select>
    </label>
  );
}

function SaveStatus() {
  const dirty = useProjectStore(selectIsDirty);
  const lastSavedAt = useProjectStore((s) => s.lastSavedAt);
  const saving = useStatusStore((s) => s.saving);
  const error = useStatusStore((s) => s.error);
  const lastAuto = useStatusStore((s) => s.lastAuto);

  let state = 'dirty';
  let text = 'Niet opgeslagen';
  if (error) {
    state = 'error';
    text = error;
  } else if (saving) {
    state = 'saving';
    text = 'Opslaan…';
  } else if (!dirty && lastSavedAt) {
    state = 'saved';
    const time = new Date(lastSavedAt).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
    text = `${lastAuto ? 'Automatisch opgeslagen' : 'Opgeslagen'} om ${time}`;
  } else if (lastSavedAt) {
    text = 'Niet-opgeslagen wijzigingen';
  }

  return (
    <div className="save-status" data-state={state} role="status" title={text}>
      <span className="dot" />
      <span className="save-text">{text}</span>
    </div>
  );
}

function ProjectName() {
  const name = useProjectStore((s) => s.project.name);
  const rename = useProjectStore((s) => s.renameProject);
  const [value, setValue] = useState(name);
  useEffect(() => setValue(name), [name]);

  return (
    <input
      className="project-name"
      aria-label="Projectnaam"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => (value.trim() ? rename(value) : setValue(name))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          setValue(name);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

export function TopBar() {
  const workspace = useUiStore((s) => s.workspace);
  const setWorkspace = useUiStore((s) => s.setWorkspace);
  const setDialog = useUiStore((s) => s.setDialog);
  const email = useSessionStore((s) => s.email);

  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark" aria-hidden>
          <Box size={14} strokeWidth={2.4} />
        </div>
        <ProjectName />
        <VariantSwitcher />
      </div>

      <nav className="mainnav" aria-label="Hoofdnavigatie">
        {NAV.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" aria-pressed={workspace === id} onClick={() => setWorkspace(id)}>
            <Icon size={14} />
            {label}
          </button>
        ))}
      </nav>

      <div className="topbar-actions">
        <IconButton tip={'Nieuw project\nLeeg, uit Floorplanner of met een onderlegger'} onClick={() => setDialog('new')}>
          <FilePlus2 size={16} />
        </IconButton>
        <IconButton tip={'Openen\nOpgeslagen projecten of een projectbestand'} onClick={() => setDialog('open')}>
          <FolderOpen size={16} />
        </IconButton>
        <IconButton tip={'Floorplanner importeren\nEen .fml-bestand omzetten naar bewerkbare muren'} onClick={() => setDialog('fml')}>
          <FileInput size={16} />
        </IconButton>
        <IconButton tip={'Opslaan  ⌘S\nLokaal in deze browser. Automatisch opslaan staat standaard aan.'} onClick={() => void saveCurrentProject()}>
          <Save size={16} />
        </IconButton>
        <IconButton tip={'Exporteren\nProject met onderleggers als .istudio-pakket'} onClick={() => void exportCurrentProject()}>
          <Download size={16} />
        </IconButton>
        <IconButton tip={isCloud() ? `Account, opslag en back-up\nIngelogd als ${email ?? ''}` : 'Opslag en back-up\nAlles in één bestand bewaren of terugzetten'} onClick={() => setDialog('storage')}>
          {isCloud() ? <UserRound size={16} /> : <Archive size={16} />}
        </IconButton>
        <IconButton tip={'AI-hulp\nOntwerper, Personal Shopper en assistent'} onClick={() => setDialog('ai-help')}>
          <Wand2 size={16} />
        </IconButton>
        <IconButton tip={'AI-instellingen\nDiensten, sleutels, modellen, privacy en gebruik'} onClick={() => setDialog('ai')}>
          <Sparkles size={16} />
        </IconButton>
        <SaveStatus />
      </div>
    </header>
  );
}
