import { useEffect, useMemo } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { Grid, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { designBounds, type CustomPart } from '../../model/custom';
import { partMesh } from '../../viewport/customBuilder';
import { useSlotMaterials } from '../../viewport/useSurfaceMaterial';

/** 3D-voorvertoning in de maatwerkeditor, met dezelfde materialen als de werkruimte. */

function Model({ parts, selected, onSelect }: { parts: CustomPart[]; selected: string[]; onSelect: (id: string | null, add: boolean) => void }) {
  const group = useMemo(() => {
    const g = new THREE.Group();
    for (const p of parts) g.add(partMesh(p));
    return g;
  }, [parts]);
  useEffect(() => () => group.traverse((o) => ((o as THREE.Mesh).geometry?.dispose(), ((o as THREE.Mesh).material as THREE.Material | undefined)?.dispose?.())), [group]);
  const overrides = useMemo(() => Object.fromEntries(parts.map((p) => [p.id, { materialId: p.materialId }])), [parts]);
  const rotations = useMemo(() => Object.fromEntries(parts.map((p) => [p.id, p.grain === 'vertical' ? Math.PI / 2 : 0])), [parts]);
  const materials = useSlotMaterials(overrides, rotations);
  const originals = useMemo(() => new Map<THREE.Mesh, THREE.Material | THREE.Material[]>(), [group]);
  useMemo(() => {
    group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (!originals.has(mesh)) originals.set(mesh, mesh.material);
      mesh.material = materials.get(mesh.userData.slot as string) ?? originals.get(mesh)!;
    });
  }, [group, materials, originals]);
  const sel = new Set(selected);
  const edges = useMemo(
    () =>
      parts
        .filter((p) => sel.has(p.id))
        .map((p) => {
          const m = partMesh(p);
          const e = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), new THREE.LineBasicMaterial({ color: '#c7955b' }));
          e.position.copy(m.position);
          e.rotation.copy(m.rotation);
          e.scale.copy(m.scale);
          return e;
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [parts, selected.join(',')],
  );
  return (
    <group>
      <primitive
        object={group}
        onPointerDown={(e: { stopPropagation: () => void; object: THREE.Object3D; nativeEvent: PointerEvent; delta: number }) => {
          e.stopPropagation();
          onSelect((e.object.userData.partId as string) ?? null, e.nativeEvent.shiftKey || e.nativeEvent.metaKey);
        }}
      />
      {edges.map((e, i) => (
        <primitive key={i} object={e} />
      ))}
    </group>
  );
}

function Fit({ parts }: { parts: CustomPart[] }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update: () => void } | null;
  const key = parts.length ? 'x' : '';
  useEffect(() => {
    if (!parts.length) return;
    const b = designBounds(parts);
    const c = new THREE.Vector3((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
    const r = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
    camera.position.set(c.x + r * 0.9, c.y + r * 0.6, c.z + r * 1.5);
    camera.lookAt(c);
    if (controls) {
      controls.target.copy(c);
      controls.update();
    }
    // Alleen bij openen passend maken, niet bij iedere wijziging.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, controls]);
  return null;
}

export function Preview3D({ parts, selected, onSelect }: { parts: CustomPart[]; selected: string[]; onSelect: (id: string | null, add: boolean) => void }) {
  return (
    <Canvas camera={{ fov: 40, near: 0.01, far: 200 }} dpr={[1, 2]} gl={{ preserveDrawingBuffer: true }} onPointerMissed={() => onSelect(null, false)}>
      <color attach="background" args={['#f3f2ef']} />
      <hemisphereLight args={['#ffffff', '#d9d2c5', 0.9]} />
      <directionalLight position={[3, 5, 4]} intensity={1.6} />
      <directionalLight position={[-4, 3, -2]} intensity={0.5} />
      <Model parts={parts} selected={selected} onSelect={onSelect} />
      <Grid position={[0, -0.001, 0]} cellSize={0.1} sectionSize={1} cellColor="#d5d2cc" sectionColor="#b9b4ab" infiniteGrid fadeDistance={20} followCamera={false} />
      <OrbitControls makeDefault />
      <Fit parts={parts} />
    </Canvas>
  );
}
