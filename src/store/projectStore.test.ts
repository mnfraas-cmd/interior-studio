import type { RoomElement } from '../model/types';
import { selectCanRedo, selectCanUndo, selectIsDirty, useProjectStore } from './projectStore';

const store = () => useProjectStore.getState();
const room = () => store().project.elements.find((e) => e.type === 'room') as RoomElement;

beforeEach(() => store().newProject({ withTestRoom: true }));

describe('projectstore', () => {
  it('begint met een testkamer op de begane grond', () => {
    expect(store().project.floors).toHaveLength(1);
    expect(room().width).toBe(4);
    expect(selectCanUndo(store())).toBe(false);
  });

  it('maakt een afmetingswijziging ongedaan en weer opnieuw', () => {
    store().updateElement(room().id, { width: 5.2 });
    expect(room().width).toBe(5.2);
    store().undo();
    expect(room().width).toBe(4);
    expect(selectCanRedo(store())).toBe(true);
    store().redo();
    expect(room().width).toBe(5.2);
  });

  it('wist de redo-stapel na een nieuwe actie', () => {
    store().updateElement(room().id, { width: 5 });
    store().undo();
    store().updateElement(room().id, { depth: 2 });
    expect(selectCanRedo(store())).toBe(false);
  });

  it('legt geen undo-stap vast als er niets verandert', () => {
    store().updateElement(room().id, { width: 4 });
    expect(selectCanUndo(store())).toBe(false);
  });

  it('maakt van een sleepbeweging één undo-stap', () => {
    const id = room().id;
    store().beginTransient();
    for (let i = 1; i <= 5; i += 1) {
      store().updateTransient((d) => {
        (d.elements.find((e) => e.id === id) as RoomElement).position = { x: i * 0.1, z: 0 };
      });
    }
    store().endTransient('Verplaatsen');
    expect(store().past).toHaveLength(1);
    expect(room().position.x).toBeCloseTo(0.5);
    store().undo();
    expect(room().position.x).toBe(0);
  });

  it('voegt blokken, kamers en verdiepingen toe en verwijdert ze', () => {
    const floorId = store().project.floors[0].id;
    const blockId = store().addBlock(floorId);
    expect(store().project.elements).toHaveLength(2);
    store().removeElement(blockId);
    expect(store().project.elements).toHaveLength(1);
    store().undo();
    expect(store().project.elements).toHaveLength(2);

    const newFloor = store().addFloor();
    const floor = store().project.floors.find((f) => f.id === newFloor)!;
    expect(floor.elevation).toBeCloseTo(2.6);
  });

  it('geeft duplicaten een eigen id en naam', () => {
    const copyId = store().duplicateElement(room().id)!;
    const copy = store().project.elements.find((e) => e.id === copyId)!;
    expect(copy.id).not.toBe(room().id);
    expect(copy.name).not.toBe(room().name);
  });

  it('houdt de opslagstatus bij, ook na undo', () => {
    store().markSaved(new Date().toISOString());
    expect(selectIsDirty(store())).toBe(false);
    store().updateElement(room().id, { height: 3 });
    expect(selectIsDirty(store())).toBe(true);
    store().markSaved(new Date().toISOString());
    store().undo();
    expect(selectIsDirty(store())).toBe(true);
  });
});

describe('nieuw project', () => {
  it('begint standaard met een lege woning', () => {
    store().newProject();
    expect(store().project.elements).toHaveLength(0);
    expect(store().project.floors).toHaveLength(1);
  });

  it('verwijdert openingen samen met hun muur', () => {
    store().newProject();
    const floorId = store().project.floors[0].id;
    store().addElements(
      [
        { id: 'w1', type: 'wall', name: 'M', floorId, a: { x: 0, z: 0 }, b: { x: 4, z: 0 }, thickness: 0.1, height: 2.6, faces: { left: { materialId: null, offsetU: 0, offsetV: 0, rotation: 0 }, right: { materialId: null, offsetU: 0, offsetV: 0, rotation: 0 } } },
        { id: 'o1', type: 'opening', name: 'Deur', floorId, wallId: 'w1', kind: 'door', offset: 1, width: 0.9, height: 2.1, sill: 0, hingeAtEnd: false, opensToRight: false },
      ],
      'test',
    );
    store().removeElement('w1');
    expect(store().project.elements).toHaveLength(0);
    store().undo();
    expect(store().project.elements).toHaveLength(2);
  });
});
