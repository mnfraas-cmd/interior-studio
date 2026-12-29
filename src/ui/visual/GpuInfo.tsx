import { useEffect, useState } from 'react';
import { getViewportApi } from '../../viewport/viewportApi';

/** Wat de GPU nu vasthoudt: helpt bij trage weergave op een oudere Mac. */
export function GpuInfo() {
  const [info, setInfo] = useState<ReturnType<NonNullable<ReturnType<typeof getViewportApi>>['gpu']> | null>(null);
  useEffect(() => {
    const tick = () => setInfo(getViewportApi()?.gpu() ?? null);
    tick();
    const t = setInterval(tick, 2000);
    return () => clearInterval(t);
  }, []);
  if (!info) return null;
  return (
    <dl className="gpu-info" data-testid="gpu-info">
      <dt>GPU</dt>
      <dd title={info.renderer}>{info.renderer.replace(/^ANGLE \((.*)\)$/, '$1').slice(0, 60)}</dd>
      <dt>Texturen</dt>
      <dd>{info.textures}</dd>
      <dt>Geometrieën</dt>
      <dd>{info.geometries}</dd>
      <dt>Shaders</dt>
      <dd>{info.programs}</dd>
      <dt>Laatste beeld</dt>
      <dd>
        {info.drawCalls} tekenopdrachten · {Math.round(info.triangles / 1000)}k driehoeken
      </dd>
      <dt>Max. textuur</dt>
      <dd>{info.maxTexture} px</dd>
    </dl>
  );
}
