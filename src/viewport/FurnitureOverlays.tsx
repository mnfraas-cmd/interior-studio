import { useMemo } from 'react';
import { Html, Line } from '@react-three/drei';
import { clearances, convexOverlap, footprintCorners, footprintOf } from '../core/furniture';
import { formatLength } from '../core/units';
import type { FurnitureElement } from '../model/types';
import { useProjectStore } from '../store/projectStore';
import { useUiStore } from '../store/uiStore';
import type { FloorScene } from './sceneData';

/** Rugs en andere platte producten (onder 3 cm) tellen niet mee voor overlap. */
const FLAT = 0.03;

/** Welke meubels overlappen met een muur of met een ander meubel (in hoogte én grondvlak)? */
export function computeOverlaps(scene: FloorScene): Map<string, string[]> {
  const furniture = scene.elements.filter((e): e is FurnitureElement => e.type === 'furniture' && e.height >= FLAT);
  const polys = new Map(furniture.map((f) => [f.id, footprintCorners(footprintOf(f))]));
  const result = new Map<string, string[]>();
  const add = (id: string, what: string) => result.set(id, [...(result.get(id) ?? []), what]);
  for (let i = 0; i < furniture.length; i += 1) {
    const a = furniture[i];
    for (const g of scene.geometries.values()) {
      if (a.elevation < g.wall.height && convexOverlap(polys.get(a.id)!, g.footprint)) add(a.id, g.wall.name);
    }
    for (let j = i + 1; j < furniture.length; j += 1) {
      const b = furniture[j];
      const vertical = a.elevation < b.elevation + b.height && b.elevation < a.elevation + a.height;
      if (vertical && convexOverlap(polys.get(a.id)!, polys.get(b.id)!)) {
        add(a.id, b.name);
        add(b.id, a.name);
      }
    }
  }
  return result;
}

/** Vrije ruimte rondom het geselecteerde meubel: lijnen met maten naar muren en meubels. */
export function ClearanceLines({ scene }: { scene: FloorScene }) {
  const selectedId = useUiStore((s) => s.selectedId);
  const tool = useUiStore((s) => s.tool);
  const unit = useProjectStore((s) => s.project.settings.displayUnit);
  const f = scene.elements.find((e): e is FurnitureElement => e.id === selectedId && e.type === 'furniture');

  const lines = useMemo(() => {
    if (!f) return [];
    const walls = [...scene.geometries.values()].map((g) => g.footprint);
    const others = scene.elements
      .filter((e): e is FurnitureElement => e.type === 'furniture' && e.id !== f.id && e.height >= FLAT)
      .map((o) => footprintCorners(footprintOf(o)));
    return clearances(f, walls, others, 6);
  }, [f, scene]);

  if (!f || tool !== 'select') return null;
  const y = scene.floor.elevation + 0.06;
  return (
    <group>
      {lines.map((c) => (
        <group key={c.direction}>
          <Line points={[[c.from.x, y, c.from.z], [c.to.x, y, c.to.z]]} color="#4a7ec2" lineWidth={1.2} dashed dashSize={0.06} gapSize={0.04} />
          <Html position={[(c.from.x + c.to.x) / 2, y, (c.from.z + c.to.z) / 2]} center zIndexRange={[7, 0]} style={{ pointerEvents: 'none' }}>
            <div className="clearance-label">{formatLength(c.distance, unit)}</div>
          </Html>
        </group>
      ))}
    </group>
  );
}
