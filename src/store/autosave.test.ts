import { loadProject } from '../persistence/db';
import { saveCurrentProject } from './projectActions';
import { selectIsDirty, useProjectStore } from './projectStore';

describe('opslaan zonder verlies', () => {
  it('blijft "niet opgeslagen" als er tijdens het opslaan iets verandert, en slaat dat daarna alsnog op', async () => {
    const store = useProjectStore.getState();
    store.newProject();
    const floorId = useProjectStore.getState().project.floors[0].id;
    useProjectStore.getState().addBlock(floorId);

    const pending = saveCurrentProject({ auto: true });
    // Wijziging terwijl het opslaan bezig is.
    useProjectStore.getState().addBlock(floorId);
    await pending;

    const state = useProjectStore.getState();
    expect(selectIsDirty(state)).toBe(false);
    const stored = await loadProject(state.project.id);
    expect(stored?.project.elements.filter((e) => e.type === 'block')).toHaveLength(2);
  });

  it('markeert alleen de weggeschreven revisie als opgeslagen', () => {
    const s = useProjectStore.getState();
    s.newProject();
    const before = useProjectStore.getState().revision;
    useProjectStore.getState().addBlock(useProjectStore.getState().project.floors[0].id);
    useProjectStore.getState().markSaved(new Date().toISOString(), before);
    expect(selectIsDirty(useProjectStore.getState())).toBe(true);
  });
});
