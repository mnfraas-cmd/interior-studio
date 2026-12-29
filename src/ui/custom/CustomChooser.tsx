import { Boxes } from 'lucide-react';
import { CONFIGURATORS, type ConfiguratorType } from '../../model/custom';
import { useCustomEditorStore } from '../../store/customEditorStore';
import { Dialog } from '../Dialog';
import { openNewDesign } from './CustomEditorDialog';

/** Kies een configurator (of vrije meubelbouw) voor een nieuw maatwerkontwerp. */
export function CustomChooser() {
  const chooser = useCustomEditorStore((s) => s.chooser);
  if (!chooser) return null;
  const close = () => useCustomEditorStore.getState().closeChooser();
  const opening = !!chooser.wall?.openingId;
  const start = (t: ConfiguratorType | null) => {
    close();
    openNewDesign(t, chooser.wall ? { wall: chooser.wall } : undefined);
  };
  const list = CONFIGURATORS.filter((c) => (c.id === 'aroundOpening' ? opening : true));
  return (
    <Dialog title={opening ? 'Maatwerk rondom deze opening' : chooser.wall ? 'Maatwerk tegen deze wandzijde' : 'Maatwerk ontwerpen'} onClose={close} wide>
      <div className="choices two">
        {list.map((c) => (
          <button key={c.id} type="button" className={`choice${c.id === 'aroundOpening' ? ' featured' : ''}`} onClick={() => start(c.id)}>
            <span className="choice-icon"><Boxes size={18} /></span>
            <span>
              <strong>{c.label}</strong>
              <span className="muted">{c.text}</span>
            </span>
          </button>
        ))}
        <button type="button" className="choice" onClick={() => start(null)}>
          <span className="choice-icon"><Boxes size={18} /></span>
          <span>
            <strong>Vrije meubelbouw</strong>
            <span className="muted">Samenstellen uit blokken, platen, cilinders, afgeronde en vrije vormen</span>
          </span>
        </button>
      </div>
      {!opening && <p className="muted small">Een kast rondom een deur of doorgang start je vanuit de eigenschappen van die opening.</p>}
    </Dialog>
  );
}
