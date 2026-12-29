import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { treatmentSize } from '../core/planning';
import { pointInPolygon } from '../core/polygon';
import { TREATMENT_TYPES, type WindowTreatment } from '../model/planning';
import type { OpeningElement } from '../model/types';
import type { WallFrame } from '../core/walls';
import { useFloorScene } from './sceneData';
import { useSurfaceMaterial } from './useSurfaceMaterial';

/** Golvend paneel (gordijn): breedte w, hoogte h, plooien met amplitude a. */
function curtainGeometry(w: number, h: number, folds: number, amp: number): THREE.BufferGeometry {
  const seg = Math.max(8, Math.round(folds * 8));
  const g = new THREE.PlaneGeometry(w, h, seg, 1);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    pos.setZ(i, Math.sin(((x + w / 2) / w) * folds * Math.PI * 2) * amp);
  }
  g.computeVertexNormals();
  return g;
}

function useFabric(t: WindowTreatment, opacity = 1): THREE.Material {
  const surf = useSurfaceMaterial(t.materialId ? { materialId: t.materialId, offsetU: 0, offsetV: 0, rotation: 0 } : null, { kind: 'box' });
  const plain = useMemo(() => new THREE.MeshStandardMaterial({ color: t.color, roughness: 0.95, side: THREE.DoubleSide, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 }), [t.color, opacity]);
  useEffect(() => () => plain.dispose(), [plain]);
  if (surf && opacity >= 1) {
    surf.side = THREE.DoubleSide;
    return surf;
  }
  return plain;
}

/** Raambekleding in 3D aan de binnenkant van de opening. Lokale assen: x langs de muur, z = linkerzijde. */
export function TreatmentMesh({ opening, frame, centerX, centerZ }: { opening: OpeningElement; frame: WallFrame; centerX: number; centerZ: number }) {
  const t = opening.treatment!;
  const { areas, floor } = useFloorScene();
  const inside = (s: number) => areas.some((a) => pointInPolygon({ x: centerX + frame.n.x * s * (frame.thickness / 2 + 0.15), z: centerZ + frame.n.z * s * (frame.thickness / 2 + 0.15) }, a.points));
  const side = inside(1) ? 1 : inside(-1) ? -1 : 1;
  const size = treatmentSize(t, opening, floor.height);
  const fabric = TREATMENT_TYPES.find((x) => x.id === t.type)?.fabric ?? false;
  const top = t.mount === 'plafond' ? floor.height - 0.02 : t.mount === 'boven-kozijn' ? Math.min(floor.height - 0.02, opening.sill + opening.height + 0.15) : opening.sill + opening.height;
  const z = side * (frame.thickness / 2 + (t.mount === 'in-dag' ? -0.04 : 0.08));
  const main = useFabric(t);
  const sheer = useFabric({ ...t, color: '#f4f1ea', materialId: null }, 0.55);

  if (fabric) {
    const panels: JSX.Element[] = [];
    const withCurtains = t.type !== 'vitrage';
    const withSheer = t.type === 'vitrage' || t.type === 'gordijnen-vitrage';
    if (withCurtains) {
      // Twee panelen; open = samengeschoven naar de zijkanten.
      const half = size.width / 2;
      const pw = Math.max(0.18, half * (1 - t.open * 0.75));
      for (const s of [-1, 1]) {
        const g = curtainGeometry(pw, size.height, Math.max(2, (pw * t.fullness) / 0.12), 0.035 + 0.02 * t.open);
        panels.push(
          <mesh key={`c${s}`} geometry={g} material={main} position={[s * (half - pw / 2), top - size.height / 2, z + side * 0.03]} castShadow receiveShadow />,
        );
      }
    }
    if (withSheer) {
      const g = curtainGeometry(size.width, size.height, Math.max(3, (size.width * 2) / 0.1), 0.015);
      panels.push(<mesh key="v" geometry={g} material={sheer} position={[0, top - size.height / 2, z - side * 0.02]} userData={{ noShadow: true }} />);
    }
    return <group>{panels}</group>;
  }
  // Rolgordijn, jaloezie, plissé, vouwgordijn: één paneel, open = opgetrokken.
  const h = Math.max(0.08, size.height * (1 - t.open));
  if (t.type === 'jaloezie') {
    const slats = Math.max(2, Math.round(h / 0.05));
    return (
      <group>
        {Array.from({ length: slats }, (_, i) => (
          <mesh key={i} material={main} position={[0, top - 0.025 - i * 0.05, z]} rotation={[0.5, 0, 0]} castShadow>
            <boxGeometry args={[size.width, 0.003, 0.045]} />
          </mesh>
        ))}
      </group>
    );
  }
  const amp = t.type === 'plisse' ? 0.008 : t.type === 'vouwgordijn' ? 0.02 : 0;
  const g = amp ? curtainGeometry(h, size.width, Math.max(2, h / (t.type === 'plisse' ? 0.025 : 0.2)), amp) : null;
  return (
    <group>
      {g ? (
        <mesh geometry={g} material={main} position={[0, top - h / 2, z]} rotation={[0, 0, Math.PI / 2]} castShadow />
      ) : (
        <mesh material={main} position={[0, top - h / 2, z]} castShadow>
          <planeGeometry args={[size.width, h]} />
        </mesh>
      )}
      <mesh position={[0, top - 0.03, z]} castShadow>
        <boxGeometry args={[size.width + 0.04, 0.05, 0.05]} />
        <meshStandardMaterial color="#e8e5df" />
      </mesh>
    </group>
  );
}
