import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { snapTo } from '../core/units';
import { underlaySize } from '../core/underlay';
import type { Underlay } from '../model/types';
import { getAssetUrl } from '../persistence/assetCache';
import { useProjectStore } from '../store/projectStore';
import { dragOrigin } from '../store/transient';
import { useUiStore } from '../store/uiStore';
import { VIEW_COLORS } from './theme';
import { useGroundDrag } from './useGroundDrag';
import { useThree } from '@react-three/fiber';

/** Plattegrond als onderlegger: schaalvast vlak op de vloer, onder muren en ruimtes. */
export function UnderlayMesh({ underlay, floorElevation }: { underlay: Underlay; floorElevation: number }) {
  const [texture, setTexture] = useState<THREE.Texture | null>(null);
  const [missing, setMissing] = useState(false);
  const invalidate = useThree((s) => s.invalidate);
  const selected = useUiStore((s) => s.selectedId === underlay.id);

  useEffect(() => {
    let cancelled = false;
    let loaded: THREE.Texture | null = null;
    void getAssetUrl(underlay.assetId).then((url) => {
      if (cancelled) return;
      if (!url) {
        setMissing(true);
        return;
      }
      new THREE.TextureLoader().load(url, (t) => {
        if (cancelled) return t.dispose();
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 4;
        loaded = t;
        setTexture(t);
        invalidate();
      });
    });
    return () => {
      cancelled = true;
      loaded?.dispose();
    };
  }, [underlay.assetId, invalidate]);

  const drag = useGroundDrag({
    enabled: !underlay.locked,
    floorElevation,
    label: `${underlay.name} verplaatsen`,
    onSelect: () => {
      if (!underlay.locked) useUiStore.getState().select(underlay.id);
    },
    onMove: (start, current) => {
      const original = dragOrigin().underlays.find((u) => u.id === underlay.id);
      if (!original) return;
      const grid = useProjectStore.getState().project.settings.gridSize;
      const snap = useUiStore.getState().snapping;
      const dx = snap ? snapTo(current.x - start.x, grid) : current.x - start.x;
      const dz = snap ? snapTo(current.z - start.z, grid) : current.z - start.z;
      useProjectStore.getState().updateTransient((draft) => {
        const u = draft.underlays.find((x) => x.id === underlay.id);
        if (u) u.position = { x: original.position.x + dx, z: original.position.z + dz };
      });
    },
  });

  if (!underlay.visible) return null;
  const { width, depth } = underlaySize(underlay);
  // Vergrendeld: geen klikgebied, zodat je er gewoon doorheen tekent.
  const handlers = underlay.locked ? {} : drag;

  return (
    <group position={[underlay.position.x, floorElevation + 0.008, underlay.position.z]} rotation={[0, -underlay.rotation, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={2} {...handlers}>
        <planeGeometry args={[width, depth]} />
        {texture ? (
          <meshBasicMaterial map={texture} transparent opacity={underlay.opacity} depthWrite={false} toneMapped={false} />
        ) : (
          <meshBasicMaterial color={missing ? '#e2b4ad' : '#dddad4'} transparent opacity={0.4} depthWrite={false} />
        )}
      </mesh>
      {selected && (
        <lineSegments rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]}>
          <edgesGeometry args={[new THREE.PlaneGeometry(width, depth)]} />
          <lineBasicMaterial color={VIEW_COLORS.accent} />
        </lineSegments>
      )}
    </group>
  );
}
