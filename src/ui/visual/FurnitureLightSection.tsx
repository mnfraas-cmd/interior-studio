import { useMemo } from 'react';
import { Lightbulb } from 'lucide-react';
import { createId } from '../../core/ids';
import { defaultLightSpec, type LightKind } from '../../model/lighting';
import type { FurnitureElement } from '../../model/types';
import { useProjectStore } from '../../store/projectStore';
import { useUiStore } from '../../store/uiStore';

/** Raadt de soort lamp uit de naam van het product (alleen als startwaarde; aanpasbaar). */
function guessKind(name: string): LightKind {
  const n = name.toLowerCase();
  if (/hang|pendel|pendant/.test(n)) return 'pendant';
  if (/vloer|staand|floor/.test(n)) return 'floor';
  if (/wand|wall/.test(n)) return 'wall';
  if (/spot/.test(n)) return 'spot';
  if (/plafond|ceiling/.test(n)) return 'ceiling';
  return 'table';
}

/** Een geplaatste lamp uit de bibliotheek koppelen aan een werkende lichtbron die meebeweegt. */
export function FurnitureLightSection({ furniture: f }: { furniture: FurnitureElement }) {
  const lights = useProjectStore((s) => s.project.lights);
  const linked = useMemo(() => lights.filter((l) => l.furnitureId === f.id), [lights, f.id]);
  const product = useProjectStore((s) => s.project.products.find((p) => p.id === f.productId));
  const add = () => {
    const kind = guessKind(`${product?.name ?? ''} ${f.name}`);
    // Lichtbron: bij een hanglamp onderin de kap, anders net onder de bovenkant.
    const elevation = kind === 'pendant' ? Math.min(0.15, f.height * 0.2) : f.height * 0.85;
    const light = { id: createId('light'), name: `Licht ${f.name}`, floorId: f.floorId, position: { x: 0, z: 0 }, elevation, spec: defaultLightSpec(kind), furnitureId: f.id };
    useProjectStore.getState().addLight(light, `${f.name}: werkend licht`);
    useUiStore.getState().select(light.id);
  };
  return (
    <div className="section">
      <h3 className="section-title">
        <Lightbulb size={12} /> Licht
      </h3>
      {linked.length ? (
        linked.map((l) => (
          <button key={l.id} type="button" className="btn small wide" onClick={() => useUiStore.getState().select(l.id)}>
            {l.name} · {l.spec.lumen} lm · {l.spec.kelvin} K
          </button>
        ))
      ) : (
        <>
          <p className="muted small">Is dit een lamp? Koppel er een werkende lichtbron aan; die beweegt mee met het meubel.</p>
          <button type="button" className="btn small wide" onClick={add}>
            <Lightbulb size={12} /> Werkend licht toevoegen
          </button>
        </>
      )}
    </div>
  );
}
