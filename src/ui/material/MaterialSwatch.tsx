import { Canvas } from '@react-three/fiber';
import { OrthographicCamera } from '@react-three/drei';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { Material } from '../../model/materials';
import { useAssetUrl } from '../useAssetUrl';
import { useSurfaceMaterial } from '../../viewport/useSurfaceMaterial';

/** Klein staal voor de bibliotheek: de textuur, anders een afbeelding, anders de kleur. */
export function MaterialThumb({ material, size = 'normal' }: { material: Material; size?: 'normal' | 'large' }) {
  const id =
    material.texture?.assetId ??
    material.layout?.variants[0]?.assetId ??
    material.images.find((i) => i.role === 'texture' || i.role === 'swatch')?.assetId ??
    material.images.find((i) => i.role !== 'ambiance')?.assetId ??
    material.images[0]?.assetId;
  const url = useAssetUrl(id);
  const colors = material.layout?.colors.length ? material.layout.colors : [material.color];
  return (
    <div className={`mat-thumb ${size}`} style={{ background: url ? undefined : colors.length > 1 ? `linear-gradient(135deg, ${colors.join(', ')})` : material.color }}>
      {url && <img src={url} alt="" draggable={false} />}
    </div>
  );
}

function PreviewPlane({ material, width, height }: { material: Material; width: number; height: number }) {
  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(width, height);
    // UV in meters, zoals op een wandvlak.
    const pos = g.attributes.position;
    const uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i += 1) uv.setXY(i, pos.getX(i) + width / 2, pos.getY(i) + height / 2);
    uv.needsUpdate = true;
    return g;
  }, [width, height]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const mat = useSurfaceMaterial({ materialId: material.id, offsetU: 0, offsetV: 0, rotation: 0 }, { kind: 'face', origin: 0 }, material);
  return <mesh geometry={geometry}>{mat ? <primitive object={mat} attach="material" /> : <meshStandardMaterial color={material.color} />}</mesh>;
}

/**
 * Voorvertoning op ware schaal: een stuk wand of vloer van `width` × `height` meter met
 * precies de weergave van de werkruimte. Met maatstrepen per 10 cm.
 */
export function MaterialPreview({ material }: { material: Material; width?: number; height?: number }) {
  // Vaste schaal (130 px per meter); het stuk wand vult de beschikbare breedte.
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 260, h: 170 });
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  const width = Math.max(0.5, size.w / 130);
  const height = Math.max(0.5, size.h / 130);
  return (
    <div className="mat-preview" ref={ref}>
      <Canvas frameloop="demand" dpr={[1, 2]} gl={{ preserveDrawingBuffer: true }}>
        <OrthographicCamera makeDefault position={[0, 0, 5]} zoom={130} />
        <color attach="background" args={['#f7f6f3']} />
        <ambientLight intensity={1.1} />
        <directionalLight position={[0.4, 0.7, 1]} intensity={1.5} />
        <PreviewPlane material={material} width={width} height={height} />
      </Canvas>
      <div className="mat-preview-scale">
        <span style={{ width: 130 * 0.5 }} />
        50 cm · stuk van {width.toFixed(1).replace('.', ',')} × {height.toFixed(1).replace('.', ',')} m
      </div>
    </div>
  );
}
