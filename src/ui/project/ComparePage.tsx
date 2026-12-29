import { useEffect, useMemo, useRef, useState } from 'react';
import { Columns2, Link2, RefreshCw, SplitSquareHorizontal } from 'lucide-react';
import { computeBudget, materialUsage } from '../../core/planning';
import { planToCanvas } from '../../core/planDrawing';
import { budgetCategoryLabel } from '../../model/planning';
import { focalToFov } from '../../model/lighting';
import { variantState } from '../../model/variants';
import { useProjectStore } from '../../store/projectStore';
import { useActiveFloor } from '../../store/selectors';
import { useUiStore } from '../../store/uiStore';
import { waitForIdle } from '../../viewport/loadTracker';
import { captureVariants, currentPose, type Pose } from './capture';
import { AssetImg, Bars, euro0, PageHeader } from './common';

type Mode = '2d' | '3d' | 'realistisch' | 'renders' | 'paletten' | 'kosten';
const MODES: { id: Mode; label: string }[] = [
  { id: '2d', label: '2D-plattegrond' },
  { id: '3d', label: '3D' },
  { id: 'realistisch', label: 'Realistisch' },
  { id: 'renders', label: 'Opgeslagen renders' },
  { id: 'paletten', label: 'Materiaalpaletten' },
  { id: 'kosten', label: 'Totale kosten' },
];

function Plan({ variantId }: { variantId: string }) {
  const project = useProjectStore((s) => s.project);
  const floor = useActiveFloor();
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const st = variantState(project, variantId);
    planToCanvas(ref.current, { kind: 'furnished', floorId: floor.id, elements: st.elements, lights: st.lights, products: project.products, materials: project.materials, floorColors: true }, '#ffffff');
  }, [project, variantId, floor.id]);
  return <canvas ref={ref} width={1200} height={800} className="cmp-img" />;
}

/** Voor-en-na met een verschuifbare scheidingslijn. */
function Slider({ a, b, labelA, labelB }: { a: string; b: string; labelA: string; labelB: string }) {
  const [pos, setPos] = useState(50);
  const ref = useRef<HTMLDivElement>(null);
  const drag = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    setPos(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)));
  };
  return (
    <div className="ba-slider" ref={ref} onPointerDown={(e) => { (e.target as Element).setPointerCapture(e.pointerId); drag(e); }} onPointerMove={(e) => e.buttons && drag(e)} data-testid="before-after">
      <img src={b} alt={labelB} draggable={false} />
      <img src={a} alt={labelA} draggable={false} style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }} />
      <div className="ba-line" style={{ left: `${pos}%` }}>
        <span />
      </div>
      <span className="ba-label left">{labelA}</span>
      <span className="ba-label right">{labelB}</span>
      <input type="range" min={0} max={100} value={pos} onChange={(e) => setPos(Number(e.target.value))} aria-label="Scheidingslijn" className="ba-range" />
    </div>
  );
}

/** Twee tot vier varianten naast elkaar, of voor-en-na met een schuifbalk. */
export function ComparePage() {
  const project = useProjectStore((s) => s.project);
  const [ids, setIds] = useState<string[]>(() => project.variants.slice(0, 2).map((v) => v.id));
  const [mode, setMode] = useState<Mode>('3d');
  const [slider, setSlider] = useState(false);
  const [sync, setSync] = useState(true);
  const [cameraId, setCameraId] = useState<string>('');
  const [perCam, setPerCam] = useState<Record<string, string>>({});
  const [shots, setShots] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState<string>('');
  const [renderPick, setRenderPick] = useState<Record<string, string>>({});
  const valid = ids.filter((id) => project.variants.some((v) => v.id === id)).slice(0, 4);
  const name = (id: string) => project.variants.find((v) => v.id === id)?.name ?? '';
  const camsOf = (id: string) => variantState(project, id).cameras;
  const activeCams = project.cameras;

  const toggle = (id: string) => setIds((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 4 ? s : [...s, id]));

  const poseFor = (variantId: string, fallback: Pose | null): Pose | null => {
    const camId = sync ? cameraId : perCam[variantId] ?? '';
    const cam = (sync ? activeCams : camsOf(variantId)).find((c) => c.id === camId);
    if (cam) return { position: cam.position, yaw: cam.yaw, pitch: cam.pitch, fov: focalToFov(cam.focalLength), verticalCorrection: cam.verticalCorrection };
    return fallback;
  };

  const refresh = async () => {
    if (mode !== '3d' && mode !== 'realistisch') return;
    setBusy('Beelden maken…');
    try {
      if (useUiStore.getState().viewMode !== '3d') {
        useUiStore.getState().setViewMode('3d');
        await waitForIdle(3000);
      }
      const base = currentPose();
      const reqs = valid.map((id) => ({ variantId: id, quality: (mode === 'realistisch' ? 'realistic' : 'design') as 'realistic' | 'design', width: 960, height: 600, pose: poseFor(id, base)!, walls: (sync ? cameraId : perCam[id]) ? ('full' as const) : ('low' as const) })).filter((r) => r.pose);
      const res = await captureVariants(reqs, (d, t) => setBusy(`Beeld ${d} van ${t}…`));
      const next: Record<string, string | null> = {};
      reqs.forEach((r, i) => (next[`${mode}:${r.variantId}`] = res[i]));
      setShots((s) => ({ ...s, ...next }));
    } finally {
      setBusy('');
    }
  };

  const palettes = useMemo(() => (mode === 'paletten' ? Object.fromEntries(valid.map((id) => [id, materialUsage(project, id)])) : {}), [mode, project, valid.join()]);
  const costs = useMemo(() => (mode === 'kosten' ? Object.fromEntries(valid.map((id) => [id, computeBudget(project, id)])) : {}), [mode, project, valid.join()]);

  const imageFor = (id: string): string | null => {
    if (mode === '3d' || mode === 'realistisch') return shots[`${mode}:${id}`] ?? null;
    return null;
  };

  const canSlide = valid.length === 2 && (mode === '3d' || mode === 'realistisch') && valid.every((id) => imageFor(id));

  return (
    <div className="pp compare">
      <PageHeader title="Vergelijken" subtitle="Twee tot vier ontwerpvarianten naast elkaar, vanuit exact hetzelfde camerastandpunt. Daglicht is een projectinstelling en dus voor alle varianten gelijk.">
        {(mode === '3d' || mode === 'realistisch') && (
          <button type="button" className="btn primary" onClick={() => void refresh()} disabled={!!busy || valid.length < 2}>
            <RefreshCw size={13} /> {busy || 'Beelden maken'}
          </button>
        )}
      </PageHeader>
      <div className="cmp-controls">
        <div className="cmp-variants">
          {project.variants.map((v) => (
            <label key={v.id} className={`chip${valid.includes(v.id) ? ' on' : ''}`}>
              <input type="checkbox" checked={valid.includes(v.id)} onChange={() => toggle(v.id)} aria-label={`Vergelijk ${v.name}`} />
              {v.name}
            </label>
          ))}
        </div>
        <div className="seg">
          {MODES.map((m) => (
            <button key={m.id} type="button" className={mode === m.id ? 'on' : ''} onClick={() => setMode(m.id)}>
              {m.label}
            </button>
          ))}
        </div>
        {(mode === '3d' || mode === 'realistisch') && (
          <div className="cmp-cam">
            <label className="check">
              <input type="checkbox" checked={sync} onChange={(e) => setSync(e.target.checked)} /> <Link2 size={12} /> Zelfde camera, zoom en kijkrichting
            </label>
            {sync && (
              <select value={cameraId} onChange={(e) => setCameraId(e.target.value)} aria-label="Camerastandpunt">
                <option value="">Huidige 3D-weergave</option>
                {activeCams.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            )}
            <label className={`check${canSlide ? '' : ' disabled'}`}>
              <input type="checkbox" checked={slider && canSlide} disabled={!canSlide} onChange={(e) => setSlider(e.target.checked)} /> <SplitSquareHorizontal size={12} /> Voor en na
            </label>
          </div>
        )}
      </div>
      {valid.length < 2 && <p className="warn-note">Kies minstens twee varianten.</p>}
      {slider && canSlide ? (
        <Slider a={imageFor(valid[0])!} b={imageFor(valid[1])!} labelA={name(valid[0])} labelB={name(valid[1])} />
      ) : (
        <div className={`cmp-grid n${valid.length}`} data-testid="compare-grid">
          {valid.map((id) => (
            <figure key={id} className="cmp-cell">
              <figcaption>
                <Columns2 size={12} /> {name(id)}
                {!sync && (mode === '3d' || mode === 'realistisch') && (
                  <select value={perCam[id] ?? ''} onChange={(e) => setPerCam((s) => ({ ...s, [id]: e.target.value }))} aria-label={`Camera ${name(id)}`}>
                    <option value="">Huidige weergave</option>
                    {camsOf(id).map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                )}
              </figcaption>
              {mode === '2d' && <Plan variantId={id} />}
              {(mode === '3d' || mode === 'realistisch') && (imageFor(id) ? <img src={imageFor(id)!} alt={`${name(id)} ${mode}`} className="cmp-img" /> : <div className="cmp-img cmp-empty">{busy ? 'Bezig…' : 'Klik op “Beelden maken”.'}</div>)}
              {mode === 'renders' &&
                (() => {
                  const rs = project.renders.filter((r) => r.variantId === id);
                  const pick = rs.find((r) => r.id === renderPick[id]) ?? rs[rs.length - 1];
                  return rs.length ? (
                    <>
                      <AssetImg id={pick.assetId} alt={pick.name} className="cmp-img" />
                      {rs.length > 1 && (
                        <select value={pick.id} onChange={(e) => setRenderPick((s) => ({ ...s, [id]: e.target.value }))} aria-label={`Render ${name(id)}`}>
                          {rs.map((r) => (
                            <option key={r.id} value={r.id}>{r.name}</option>
                          ))}
                        </select>
                      )}
                    </>
                  ) : (
                    <div className="cmp-img cmp-empty">Nog geen opgeslagen render van deze variant.</div>
                  );
                })()}
              {mode === 'paletten' && (
                <div className="cmp-palette">
                  {(palettes[id] ?? []).map((l) => (
                    <div key={l.key} className="cmp-mat">
                      {l.material.texture?.assetId ? <AssetImg id={l.material.texture.assetId} alt={l.material.name} /> : <span style={{ background: l.material.color }} />}
                      <div>
                        <strong>{l.material.name}</strong>
                        <em>{[...new Set(l.usages.map((u) => u.what))].slice(0, 3).join(', ')}</em>
                      </div>
                    </div>
                  ))}
                  {!(palettes[id] ?? []).length && <p className="muted small">Geen materialen.</p>}
                </div>
              )}
              {mode === 'kosten' && costs[id] && (
                <div className="cmp-costs">
                  <strong className="cmp-total">{euro0(costs[id].expectedWithContingency)}</strong>
                  <span className="muted small">
                    verwacht incl. onvoorzien{costs[id].missingPrice.length ? ` · ${costs[id].missingPrice.length} zonder prijs` : ''}
                  </span>
                  <Bars data={costs[id].byCategory.map((c) => ({ label: budgetCategoryLabel(c.category), value: c.amount }))} format={euro0} />
                </div>
              )}
            </figure>
          ))}
        </div>
      )}
    </div>
  );
}
