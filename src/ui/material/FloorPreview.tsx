import { Canvas } from '@react-three/fiber';
import { OrthographicCamera, PerspectiveCamera } from '@react-three/drei';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { kelvinToHex } from '../../core/lightColor';
import { formatNumber } from '../../core/units';
import type { Material } from '../../model/materials';
import { flatShapeGeometry } from '../../viewport/geometryBuilders';
import { useSurfaceMaterial } from '../../viewport/useSurfaceMaterial';

export type PreviewView = 'top' | 'perspective';
export type PreviewLight = 'daylight' | 'warm';

function FloorPlane({ material, size, offset, rotation }: { material: Material; size: number; offset: [number, number]; rotation: number }) {
  const geometry = useMemo(
    () =>
      flatShapeGeometry([
        { x: -size / 2, z: -size / 2 },
        { x: size / 2, z: -size / 2 },
        { x: size / 2, z: size / 2 },
        { x: -size / 2, z: size / 2 },
      ]),
    [size],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  const mat = useSurfaceMaterial({ materialId: material.id, offsetU: offset[0], offsetV: offset[1], rotation }, { kind: 'floor' }, material);
  return (
    <mesh geometry={geometry} receiveShadow>
      {mat ? <primitive object={mat} attach="material" /> : <meshStandardMaterial color={material.color} />}
    </mesh>
  );
}

/** Lichtopstelling voor de voorvertoning: neutraal daglicht (±5500 K) of warm avondlicht (2700 K). */
function PreviewLights({ light }: { light: PreviewLight }) {
  if (light === 'daylight')
    return (
      <>
        <hemisphereLight args={['#f4f7ff', '#cfc8bb', 1.1]} />
        <directionalLight position={[3, 6, 2]} intensity={2.1} color={kelvinToHex(5500)} />
      </>
    );
  return (
    <>
      <hemisphereLight args={[kelvinToHex(2700), '#2a211a', 0.25]} />
      <pointLight position={[0.6, 2.4, 0.4]} intensity={9} distance={9} decay={2} color={kelvinToHex(2700)} />
      <pointLight position={[-1.6, 1.2, -1.2]} intensity={3} distance={6} decay={2} color={kelvinToHex(2400)} />
    </>
  );
}

/**
 * Voorvertoning van een vloer over meerdere vierkante meters: bovenaanzicht op vaste schaal
 * of perspectief op ooghoogte (1,6 m), met daglicht of warm licht. Zelfde shader als de woning.
 */
export function FloorPreview({
  material,
  area,
  view,
  light,
  offset = [0, 0],
  rotation = 0,
}: {
  material: Material;
  area: number;
  view: PreviewView;
  light: PreviewLight;
  offset?: [number, number];
  rotation?: number;
}) {
  const size = Math.sqrt(area);
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 420, h: 260 });
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  // Bovenaanzicht: vaste schaal, het hele vloerstuk past in beeld.
  const zoom = Math.max(1, Math.min(box.w, box.h) / size);
  const bar = size > 3 ? 1 : 0.5;
  return (
    <div className="floor-preview" ref={ref}>
      <Canvas key={view} frameloop="demand" dpr={[1, 2]} gl={{ preserveDrawingBuffer: true, toneMapping: THREE.ACESFilmicToneMapping }}>
        {view === 'top' ? (
          <OrthographicCamera makeDefault position={[0, 10, 0]} rotation={[-Math.PI / 2, 0, 0]} zoom={zoom} />
        ) : (
          <PerspectiveCamera makeDefault position={[0, 1.6, size / 2 + 0.6]} fov={55} onUpdate={(c) => c.lookAt(0, 0, -size * 0.15)} />
        )}
        <color attach="background" args={[light === 'daylight' ? '#eeece8' : '#1d1a17']} />
        <PreviewLights light={light} />
        <FloorPlane material={material} size={size} offset={offset} rotation={rotation} />
      </Canvas>
      {view === 'top' ? (
        <div className="mat-preview-scale" data-testid="floor-scale">
          <span style={{ width: zoom * bar }} />
          {bar === 1 ? '1 m' : '50 cm'} · vloer van {formatNumber(size, 1)} × {formatNumber(size, 1)} m ({formatNumber(area, 0)} m²)
        </div>
      ) : (
        <div className="mat-preview-scale">Perspectief op ooghoogte (1,6 m) · {formatNumber(area, 0)} m²</div>
      )}
    </div>
  );
}
