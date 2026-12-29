import { useEffect, useMemo } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { Grid, Html, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { formatLength } from '../../core/units';
import { useProjectStore } from '../../store/projectStore';

function Fit({ object }: { object: THREE.Object3D }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update: () => void } | null;
  useEffect(() => {
    const box = new THREE.Box3().setFromObject(object);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const r = Math.max(size.length() / 2, 0.2);
    camera.position.set(center.x + r * 1.6, center.y + r * 1.1, center.z + r * 2.0);
    camera.lookAt(center);
    if (controls) {
      controls.target.copy(center);
      controls.update();
    }
  }, [object, camera, controls]);
  return null;
}

/** Voorvertoning met draaien en zoomen, omhullende en de werkelijke maten. */
export function ModelPreview({ object, height = 300 }: { object: THREE.Object3D | null; height?: number }) {
  const unit = useProjectStore((s) => s.project.settings.displayUnit);
  const info = useMemo(() => {
    if (!object) return null;
    object.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(object);
    return { box, size: box.getSize(new THREE.Vector3()) };
  }, [object]);

  return (
    <div className="model-preview" style={{ height }}>
      <Canvas camera={{ fov: 40, near: 0.01, far: 500, position: [2, 1.5, 2.5] }} dpr={[1, 2]}>
        <color attach="background" args={['#f3f2ef']} />
        <hemisphereLight args={['#ffffff', '#d9d2c5', 1]} />
        <directionalLight position={[3, 5, 4]} intensity={1.6} />
        <directionalLight position={[-4, 3, -2]} intensity={0.5} />
        <OrbitControls makeDefault enableDamping={false} />
        <Grid cellSize={0.1} sectionSize={1} cellColor="#d5d2cc" sectionColor="#b9b4ab" infiniteGrid fadeDistance={30} position={[0, -0.001, 0]} />
        {object && <primitive object={object} />}
        {object && <Fit object={object} />}
        {info && (
          <>
            <box3Helper args={[info.box, new THREE.Color('#c7955b')]} />
            <Html position={[info.box.max.x, info.box.max.y, info.box.max.z]} style={{ pointerEvents: 'none' }}>
              <div className="dimension-label" style={{ transform: 'translate(8px,-24px)' }}>
                B {formatLength(info.size.x, unit)} · D {formatLength(info.size.z, unit)} · H {formatLength(info.size.y, unit)}
              </div>
            </Html>
          </>
        )}
      </Canvas>
      {!object && <div className="model-preview-empty">Nog geen model</div>}
    </div>
  );
}
