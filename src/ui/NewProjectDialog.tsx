import { FileInput, ImagePlus, Square, SquareDashed } from 'lucide-react';
import type { ReactNode } from 'react';
import { startNewProject } from '../store/projectActions';
import { useUiStore, type Dialog as DialogId } from '../store/uiStore';
import { Dialog } from './Dialog';

function Choice({ icon, title, text, onClick }: { icon: ReactNode; title: string; text: string; onClick: () => void }) {
  return (
    <button type="button" className="choice" onClick={onClick}>
      <span className="choice-icon">{icon}</span>
      <span>
        <strong>{title}</strong>
        <span className="muted">{text}</span>
      </span>
    </button>
  );
}

export function NewProjectDialog() {
  const open = useUiStore((s) => s.dialog === 'new');
  const setDialog = useUiStore((s) => s.setDialog);
  if (!open) return null;
  const close = () => setDialog(null);
  const start = async (options: { withTestRoom?: boolean }, next: DialogId = null) => {
    if (await startNewProject(options)) setDialog(next);
  };

  return (
    <Dialog title="Nieuw project" onClose={close}>
      <div className="choices">
        <Choice icon={<SquareDashed size={20} />} title="Lege woning" text="Begin met een lege verdieping en teken zelf de muren." onClick={() => void start({})} />
        <Choice icon={<FileInput size={20} />} title="Floorplanner-bestand (.fml)" text="Zet een bestaande plattegrond om naar bewerkbare muren, ramen, deuren en ruimtes." onClick={() => setDialog('fml')} />
        <Choice icon={<ImagePlus size={20} />} title="Plattegrond als onderlegger" text="Een PDF, PNG of JPG om op schaal overheen te tekenen." onClick={() => void start({}, 'underlay')} />
        <Choice icon={<Square size={20} />} title="Met testkamer" text="Een eenvoudige kamer van 400 × 350 cm om mee te oefenen." onClick={() => void start({ withTestRoom: true })} />
      </div>
    </Dialog>
  );
}
