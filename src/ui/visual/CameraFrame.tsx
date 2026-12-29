import { useEffect, useState } from 'react';
import { CAMERA_ASPECTS } from '../../model/lighting';
import { useProjectStore } from '../../store/projectStore';
import { useVisualStore } from '../../store/visualStore';

/** Donkere randen buiten het beeldkader van de actieve camera (beeldverhouding). */
export function CameraFrame() {
  const id = useVisualStore((s) => s.activeCameraId);
  const show = useVisualStore((s) => s.showFrame);
  const cam = useProjectStore((s) => s.project.cameras.find((c) => c.id === id));
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = document.querySelector('.viewport canvas')?.parentElement;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const ratio = CAMERA_ASPECTS.find((a) => a.id === cam?.aspect)?.ratio;
  if (!show || !cam || !ratio || !box) return null;
  const va = box.w / box.h;
  const w = ratio >= va ? box.w : box.h * ratio;
  const h = ratio >= va ? box.w / ratio : box.h;
  return (
    <div className="camera-frame" aria-hidden>
      <div className="cf-window" style={{ width: w, height: h }} />
    </div>
  );
}
