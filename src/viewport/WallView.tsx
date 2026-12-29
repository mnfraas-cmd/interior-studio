import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrthographicCamera } from '@react-three/drei';
import * as THREE from 'three';
import { ArrowLeft, Columns2, Eye, EyeOff, Move, Ruler, X } from 'lucide-react';
import { faceKey, faceSurface, type FaceSurface } from '../core/surfaces';
import { faceRects, type OpeningSpan } from '../core/walls';
import { footprintCorners, footprintOf } from '../core/furniture';
import { formatLength } from '../core/units';
import { muralPanels, stripDrop, stripLayout, wallpaperChecks } from '../core/wallpaper';
import { wallpaperRolls } from '../core/calculators';
import { materialCategoryLabel, type Material } from '../model/materials';
import { patchFinish } from '../model/surfaceTarget';
import type { FurnitureElement, SurfaceFinish } from '../model/types';
import { useMaterialStore } from '../store/materialStore';
import { useProjectStore } from '../store/projectStore';
import { useUiStore } from '../store/uiStore';
import { IconButton } from '../ui/IconButton';
import { FloorSceneContext, useFloorSceneData } from './sceneData';
import { surfaceMode, MODE } from './surfaceMaterial';
import { useMaterialById, useSurfaceMaterial } from './useSurfaceMaterial';
import { VIEW_COLORS } from './theme';

/**
 * Orthografisch wandaanzicht van één wandzijde, recht van voren en op ware verhoudingen.
 *
 * Het vlak gebruikt dezelfde UV-coördinaten (meters) en dezelfde shader als de 3D-weergave,
 * dus wat je hier ziet is exact wat er in 3D op de muur staat. Daaroverheen staan maten,
 * behangbanen, patroonrapporten, openingen en de meubels voor de muur.
 */

interface ViewState {
  cx: number;
  cy: number;
  scale: number; // pixels per meter
}

function faceGeometry(face: FaceSurface): THREE.BufferGeometry {
  const spans = face.openings.map((o) => ({ u0: o.x0, u1: o.x1, bottom: o.bottom, top: o.top })) as unknown as OpeningSpan[];
  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  for (const r of faceRects(0, face.length, face.height, spans)) {
    const base = positions.length / 3;
    const pts: [number, number][] = [
      [r.u0, r.v0],
      [r.u1, r.v0],
      [r.u1, r.v1],
      [r.u0, r.v1],
    ];
    for (const [x, y] of pts) {
      positions.push(x, y, 0);
      // Zelfde UV als het wandvlak in 3D: u = origin + x, v = hoogte.
      uvs.push(face.origin + x, y);
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array((positions.length / 3) * 3).fill(0).map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(index);
  return g;
}

function CameraSync({ view }: { view: ViewState }) {
  const camera = useThree((s) => s.camera) as THREE.OrthographicCamera;
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    camera.position.set(view.cx, view.cy, 10);
    camera.zoom = view.scale;
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, view, invalidate]);
  return null;
}

function FacePlane({ face, finish, override }: { face: FaceSurface; finish: SurfaceFinish; override?: Material | null }) {
  const geometry = useMemo(() => faceGeometry(face), [face]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const material = useSurfaceMaterial(finish, { kind: 'face', origin: face.origin }, override);
  return (
    <group>
      <mesh geometry={geometry}>{material ? <primitive object={material} attach="material" /> : <meshStandardMaterial color={VIEW_COLORS.wall3d} />}</mesh>
      {face.openings.map((o) => (
        <mesh key={o.openingId} position={[(o.x0 + o.x1) / 2, (o.bottom + o.top) / 2, -0.01]}>
          <planeGeometry args={[o.x1 - o.x0, o.top - o.bottom]} />
          <meshBasicMaterial color="#dfe7ec" />
        </mesh>
      ))}
    </group>
  );
}

function Pane({
  face,
  finish,
  override,
  view,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onWheel,
  overlay,
  label,
  action,
}: {
  face: FaceSurface;
  finish: SurfaceFinish;
  override?: Material | null;
  view: ViewState;
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onWheel: (e: React.WheelEvent<HTMLDivElement>) => void;
  overlay: (w: number, h: number) => React.ReactNode;
  label?: React.ReactNode;
  action?: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return (
    <div className="wall-pane" ref={ref} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onWheel={onWheel}>
      <Canvas frameloop="demand" dpr={[1, 2]} gl={{ antialias: true, preserveDrawingBuffer: true }}>
        <OrthographicCamera makeDefault near={0.1} far={100} position={[view.cx, view.cy, 10]} zoom={view.scale} />
        <CameraSync view={view} />
        <color attach="background" args={['#f7f6f3']} />
        <ambientLight intensity={1.15} />
        <directionalLight position={[0.3, 0.6, 1]} intensity={1.4} />
        <FacePlane face={face} finish={finish} override={override} />
      </Canvas>
      <svg className="wall-overlay" width={size.w} height={size.h}>
        {overlay(size.w, size.h)}
      </svg>
      {label && <div className="pane-label">{label}</div>}
      {action && <div className="pane-action">{action}</div>}
    </div>
  );
}

export function WallView() {
  const scene = useFloorSceneData();
  const wallView = useUiStore((s) => s.wallView);
  const unit = useProjectStore((s) => s.project.settings.displayUnit);
  const library = useMaterialStore((s) => s.materials);
  const projectMaterials = useProjectStore((s) => s.project.materials);
  const [showStrips, setShowStrips] = useState(true);
  const [showFurniture, setShowFurniture] = useState(true);
  const [showRepeats, setShowRepeats] = useState(true);
  const [moveMode, setMoveMode] = useState(false);
  const [compareId, setCompareId] = useState<string | null>(null);

  const geometry = wallView ? scene.geometries.get(wallView.wallId) : undefined;
  const face = useMemo(() => (geometry && wallView ? faceSurface(geometry, wallView.side) : null), [geometry, wallView]);
  const sceneFace = face ? scene.faces.find((f) => f.wallId === face.wallId && f.side === face.side) : undefined;
  const finish = face ? scene.finishes.get(faceKey(face.wallId, face.side)) ?? face.finish : null;
  // Doorlopend vanaf een vorige wand: dan is de effectieve afwerking een ander object dan die van het vlak zelf.
  const inherited = !!sceneFace && !!finish && finish !== sceneFace.finish;
  const material = useMaterialById(finish?.materialId);
  const compare = compareId ? projectMaterials.find((m) => m.id === compareId) ?? library.find((m) => m.id === compareId) ?? null : null;

  const [view, setView] = useState<ViewState>({ cx: 2, cy: 1.3, scale: 150 });
  const fitted = useRef<string | null>(null);
  const paneWidth = useRef(800);
  useEffect(() => {
    if (!face) return;
    const key = `${face.wallId}:${face.side}:${compare ? 2 : 1}`;
    if (fitted.current === key) return;
    fitted.current = key;
    const el = document.querySelector('.wall-panes');
    const w = (el?.clientWidth ?? 900) / (compare ? 2 : 1);
    const h = el?.clientHeight ?? 600;
    paneWidth.current = w;
    const scale = Math.min((w - 120) / Math.max(face.length, 0.5), (h - 110) / Math.max(face.height, 0.5));
    setView({ cx: face.length / 2, cy: face.height / 2 - 0.08, scale: Math.max(20, scale) });
  }, [face, compare]);

  const drag = useRef<{ x: number; y: number; view: ViewState; pattern: boolean } | null>(null);

  if (!wallView || !face || !finish) {
    return (
      <div className="wall-view empty">
        <p>Kies eerst een wandzijde: selecteer een muur in 2D of 3D en klik op een zijde, of kies “Wandaanzicht” in de eigenschappen.</p>
        <button type="button" className="btn" onClick={() => useUiStore.getState().closeWallView()}>
          <ArrowLeft size={14} /> Terug
        </button>
      </div>
    );
  }

  const target = { kind: 'wall' as const, wallId: face.wallId, side: face.side };
  const mode = material ? surfaceMode(material) : null;

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const pattern = moveMode && e.button === 0 && !!material && !inherited;
    drag.current = { x: e.clientX, y: e.clientY, view, pattern };
    if (pattern) useProjectStore.getState().beginTransient();
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x) / view.scale;
    const dy = -(e.clientY - d.y) / view.scale;
    if (!d.pattern) {
      setView({ ...d.view, cx: d.view.cx - (e.clientX - d.x) / d.view.scale, cy: d.view.cy + (e.clientY - d.y) / d.view.scale });
      return;
    }
    const start = useProjectStore.getState().transientStart;
    const base = start?.elements.find((x) => x.id === face.wallId);
    if (!base || base.type !== 'wall') return;
    const f0 = { ...face.finish, ...base.faces[face.side] };
    const round = (v: number) => Math.round(v * 1000) / 1000; // op de millimeter
    const patch: Partial<SurfaceFinish> =
      mode === MODE.wallpaper
        ? { stripStart: round((f0.stripStart ?? 0) + dx), offsetV: round(f0.offsetV - dy) }
        : mode === MODE.mural
          ? { muralX: round((f0.muralX ?? 0) + dx), muralY: round((f0.muralY ?? 0) + dy) }
          : { offsetU: round(f0.offsetU - dx), offsetV: round(f0.offsetV - dy) };
    useProjectStore.getState().updateTransient((draft) => patchFinish(draft, target, patch));
  };
  const onPointerUp = () => {
    if (drag.current?.pattern) useProjectStore.getState().endTransient(`${face.name}: patroon verschuiven`);
    drag.current = null;
  };
  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const factor = Math.exp(-e.deltaY * 0.0015);
    const mx = (e.clientX - rect.left - rect.width / 2) / view.scale + view.cx;
    const my = -(e.clientY - rect.top - rect.height / 2) / view.scale + view.cy;
    const scale = Math.min(4000, Math.max(15, view.scale * factor));
    setView({ scale, cx: mx - (mx - view.cx) * (view.scale / scale), cy: my - (my - view.cy) * (view.scale / scale) });
  };

  const furniture = showFurniture ? furnitureInFront(face, scene.elements.filter((e): e is FurnitureElement => e.type === 'furniture')) : [];

  const overlayFor = (m: Material | undefined | null) => (w: number, h: number) => {
    const sx = (x: number) => (x - view.cx) * view.scale + w / 2;
    const sy = (y: number) => h / 2 - (y - view.cy) * view.scale;
    const els: React.ReactNode[] = [];
    // Contour van het vlak
    els.push(<rect key="outline" x={sx(0)} y={sy(face.height)} width={face.length * view.scale} height={face.height * view.scale} className="wv-outline" />);
    // Openingen
    for (const o of face.openings) {
      els.push(
        <g key={`o-${o.openingId}`}>
          <rect x={sx(o.x0)} y={sy(o.top)} width={(o.x1 - o.x0) * view.scale} height={(o.top - o.bottom) * view.scale} className="wv-opening" />
          <text x={sx((o.x0 + o.x1) / 2)} y={sy(o.top) - 4} className="wv-dim" textAnchor="middle">
            {formatLength(o.x1 - o.x0, unit)}
          </text>
          {o.bottom > 0.005 && (
            <text x={sx(o.x0) + 4} y={sy(o.bottom) - 4} className="wv-dim small">
              borstwering {formatLength(o.bottom, unit)}
            </text>
          )}
        </g>,
      );
    }
    // Behangbanen en rapporten
    const ownFinish = finish;
    if (m && surfaceMode(m) === MODE.wallpaper && m.wallpaper && showStrips && m.wallpaper.direction === 'horizontal') {
      // Liggend behang: banen horizontaal, vanaf de vloer.
      const roll = m.wallpaper.rollWidth ?? m.texture?.width ?? 0;
      stripLayout(face.height, roll, ownFinish.stripStart ?? 0).forEach((s, i) => {
        if (s.x0 > 1e-6) els.push(<line key={`hseam-${s.index}`} x1={sx(0)} x2={sx(face.length)} y1={sy(s.x0)} y2={sy(s.x0)} className="wv-seam" />);
        els.push(
          <text key={`hst-${s.index}`} x={sx(face.length) + 6} y={sy((s.x0 + s.x1) / 2)} className={`wv-strip${s.full ? '' : ' cut'}`}>
            {i + 1}{!s.full ? ` · ${formatLength(s.x1 - s.x0, unit)}` : ''}
          </text>,
        );
      });
    } else if (m && surfaceMode(m) === MODE.wallpaper && m.wallpaper && showStrips) {
      const roll = m.wallpaper.rollWidth ?? m.texture?.width ?? 0;
      const strips = stripLayout(face.length, roll, ownFinish.stripStart ?? 0);
      strips.forEach((s, i) => {
        if (s.x0 > 1e-6) els.push(<line key={`seam-${s.index}`} x1={sx(s.x0)} x2={sx(s.x0)} y1={sy(0)} y2={sy(face.height)} className="wv-seam" />);
        els.push(
          <text key={`st-${s.index}`} x={sx((s.x0 + s.x1) / 2)} y={sy(face.height) + 14} className={`wv-strip${s.full ? '' : ' cut'}`} textAnchor="middle">
            {i + 1}
            {!s.full ? ` · ${formatLength(s.x1 - s.x0, unit)}` : ''}
          </text>,
        );
        const repeat = m.texture?.height;
        if (showRepeats && repeat && m.wallpaper && m.wallpaper.kind !== 'panel') {
          const drop = stripDrop(s.index, { match: m.wallpaper.match, offset: m.wallpaper.offset, texHeight: repeat, seed: 17 });
          // Begin van het rapport in deze baan: y = offsetV − drop + n · rapport
          const first = ownFinish.offsetV - drop;
          const n0 = Math.ceil((0 - first) / repeat);
          for (let n = n0; first + n * repeat <= face.height + 1e-9 && n < n0 + 200; n += 1) {
            const y = first + n * repeat;
            els.push(<line key={`r-${s.index}-${n}`} x1={sx(s.x0)} x2={sx(s.x0) + Math.min(18, (s.x1 - s.x0) * view.scale)} y1={sy(y)} y2={sy(y)} className="wv-repeat" />);
          }
        }
      });
    }
    if (m && surfaceMode(m) === MODE.mural && m.mural?.totalWidth && m.mural.totalHeight && showStrips) {
      const sc = ownFinish.muralScale ?? 1;
      const mx = ownFinish.muralX ?? 0;
      const my = ownFinish.muralY ?? 0;
      els.push(<rect key="mural" x={sx(mx)} y={sy(my + m.mural.totalHeight * sc)} width={m.mural.totalWidth * sc * view.scale} height={m.mural.totalHeight * sc * view.scale} className="wv-mural" />);
      for (const x of muralPanels({ totalWidth: m.mural.totalWidth, panelWidth: m.mural.panelWidth }, { muralX: mx, muralScale: sc })) {
        els.push(<line key={`p-${x}`} x1={sx(x)} x2={sx(x)} y1={sy(my)} y2={sy(my + m.mural.totalHeight * sc)} className="wv-seam" />);
      }
    }
    // Meubels voor de muur
    for (const f of furniture) {
      els.push(
        <g key={`f-${f.id}`}>
          <rect x={sx(f.x0)} y={sy(f.top)} width={(f.x1 - f.x0) * view.scale} height={(f.top - f.bottom) * view.scale} className="wv-furniture" />
          <text x={sx((f.x0 + f.x1) / 2)} y={sy(f.top) + 13} className="wv-dim small" textAnchor="middle">
            {f.name} · {formatLength(f.distance, unit)} voor de muur
          </text>
        </g>,
      );
    }
    // Maatlijnen
    const by = sy(0) + 26;
    els.push(
      <g key="dim-w">
        <line x1={sx(0)} x2={sx(face.length)} y1={by} y2={by} className="wv-dimline" />
        <line x1={sx(0)} x2={sx(0)} y1={by - 5} y2={by + 5} className="wv-dimline" />
        <line x1={sx(face.length)} x2={sx(face.length)} y1={by - 5} y2={by + 5} className="wv-dimline" />
        <text x={sx(face.length / 2)} y={by - 5} className="wv-dim" textAnchor="middle">
          {formatLength(face.length, unit)}
        </text>
      </g>,
    );
    const lx = sx(0) - 26;
    els.push(
      <g key="dim-h">
        <line x1={lx} x2={lx} y1={sy(0)} y2={sy(face.height)} className="wv-dimline" />
        <text x={lx - 6} y={sy(face.height / 2)} className="wv-dim" textAnchor="middle" transform={`rotate(-90 ${lx - 6} ${sy(face.height / 2)})`}>
          {formatLength(face.height, unit)}
        </text>
      </g>,
    );
    // Schaalstok: 1 m (of 10 cm bij sterk inzoomen) met centimeterverdeling
    const barLen = view.scale > 1500 ? 0.1 : 1;
    const bx = 16;
    const byy = h - 18;
    const ticks = barLen === 1 ? 10 : 10;
    els.push(
      <g key="scalebar" className="wv-scalebar">
        <rect x={bx - 6} y={byy - 20} width={barLen * view.scale + 12} height={28} rx={4} />
        <line x1={bx} x2={bx + barLen * view.scale} y1={byy} y2={byy} />
        {Array.from({ length: ticks + 1 }, (_, i) => (
          <line key={i} x1={bx + (i * barLen * view.scale) / ticks} x2={bx + (i * barLen * view.scale) / ticks} y1={byy} y2={byy - (i % 5 === 0 ? 7 : 4)} />
        ))}
        <text x={bx + (barLen * view.scale) / 2} y={byy - 9} textAnchor="middle">
          {barLen === 1 ? '1 m' : '10 cm'}
        </text>
      </g>,
    );
    return els;
  };

  const info = material ? materialSummary(material, face, finish, unit) : null;

  return (
    <FloorSceneContext.Provider value={scene}>
      <div className="wall-view">
        <div className="wall-toolbar">
          <button type="button" className="btn small" onClick={() => useUiStore.getState().closeWallView()}>
            <ArrowLeft size={14} /> Terug
          </button>
          <strong>{face.name}</strong>
          <span className="muted">
            {formatLength(face.length, unit)} × {formatLength(face.height, unit)} · netto {face.netArea.toFixed(2).replace('.', ',')} m²
          </span>
          <span className="spacer" />
          <IconButton tip={'Patroon verschuiven\nSleep in het aanzicht om de aanzet of patroonpositie te verschuiven'} pressed={moveMode} disabled={!material || inherited} onClick={() => setMoveMode(!moveMode)}>
            <Move size={15} />
          </IconButton>
          <IconButton tip="Banen en panelen tonen" pressed={showStrips} onClick={() => setShowStrips(!showStrips)}>
            <Columns2 size={15} />
          </IconButton>
          <IconButton tip="Patroonrapporten tonen (streepjes aan de linkerkant van iedere baan)" pressed={showRepeats} onClick={() => setShowRepeats(!showRepeats)}>
            <Ruler size={15} />
          </IconButton>
          <IconButton tip="Meubels voor de muur tonen" pressed={showFurniture} onClick={() => setShowFurniture(!showFurniture)}>
            {showFurniture ? <Eye size={15} /> : <EyeOff size={15} />}
          </IconButton>
          <label className="compare-select" data-tip="Vergelijk dit vlak met een ander materiaal uit je bibliotheek, zonder iets te wijzigen">
            Vergelijken met
            <select value={compareId ?? ''} onChange={(e) => setCompareId(e.target.value || null)}>
              <option value="">—</option>
              {[...library]
                .filter((m) => m.id !== material?.id)
                .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name, 'nl'))
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {materialCategoryLabel(m.category)} · {m.name}
                  </option>
                ))}
            </select>
          </label>
        </div>
        {inherited && <div className="wall-note">Het patroon loopt door vanaf de wand links hiervan. Verschuif het daar, of zet “Doorlopend rondom hoeken” uit om hier opnieuw te beginnen.</div>}
        {info && <div className="wall-note subtle">{info}</div>}
        <div className={`wall-panes${compare ? ' split' : ''}`}>
          <Pane
            face={face}
            finish={finish}
            view={view}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onWheel={onWheel}
            overlay={overlayFor(material)}
            label={compare ? <>Huidig: {material?.name ?? 'standaardafwerking'}</> : undefined}
          />
          {compare && (
            <Pane
              face={face}
              finish={finish}
              override={compare}
              view={view}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onWheel={onWheel}
              overlay={overlayFor(compare)}
              label={<>Vergelijk: {compare.name}</>}
              action={
                <>
                  <button type="button" className="btn small primary" onClick={() => (useProjectStore.getState().applyMaterial(target, compare), setCompareId(null))}>
                    Toepassen op dit vlak
                  </button>
                  <IconButton tip="Vergelijking sluiten" onClick={() => setCompareId(null)}>
                    <X size={14} />
                  </IconButton>
                </>
              }
            />
          )}
        </div>
      </div>
    </FloorSceneContext.Provider>
  );
}

/** Meubels waarvan de voorkant binnen 1,5 m voor dit vlak staat, geprojecteerd op het vlak. */
export function furnitureInFront(face: FaceSurface, furniture: FurnitureElement[]) {
  const dir = { x: (face.right.x - face.left.x) / face.length, z: (face.right.z - face.left.z) / face.length };
  // De kijker staat aan de kant van de normaal (links van links→rechts gezien van bovenaf, naar de kijker toe).
  const normal = { x: -dir.z, z: dir.x };
  const out: { id: string; name: string; x0: number; x1: number; bottom: number; top: number; distance: number }[] = [];
  for (const f of furniture) {
    const pts = footprintCorners(footprintOf(f));
    const xs = pts.map((p) => (p.x - face.left.x) * dir.x + (p.z - face.left.z) * dir.z);
    const ds = pts.map((p) => (p.x - face.left.x) * normal.x + (p.z - face.left.z) * normal.z);
    const near = Math.min(...ds);
    const x0 = Math.max(0, Math.min(...xs));
    const x1 = Math.min(face.length, Math.max(...xs));
    if (Math.max(...ds) <= 0.001 || near > 1.5 || x1 - x0 < 0.01) continue;
    out.push({ id: f.id, name: f.name, x0, x1, bottom: f.elevation, top: f.elevation + f.height, distance: Math.max(0, near) });
  }
  return out.sort((a, b) => b.distance - a.distance);
}

function materialSummary(m: Material, face: FaceSurface, finish: SurfaceFinish, unit: 'mm' | 'cm' | 'm'): string {
  const parts = [m.name];
  const checks = wallpaperChecks(m);
  if (checks.length) parts.push(`Let op: ${checks.join(' ')}`);
  if (m.texture?.width && m.texture.height) parts.push(`textuur ${formatLength(m.texture.width, unit)} × ${formatLength(m.texture.height, unit)}`);
  else if (m.texture) parts.push('textuurmaat onbekend: textuur wordt niet getoond');
  if (m.wallpaper && surfaceMode(m) === MODE.wallpaper) {
    const w = m.wallpaper;
    if (w.rollWidth) parts.push(`rolbreedte ${formatLength(w.rollWidth, unit)}`);
    if (w.patternRepeat) parts.push(`rapport ${formatLength(w.patternRepeat, unit)}`);
    parts.push(w.match === 'offset' ? `verspringend ${formatLength(w.offset, unit)}` : w.match === 'free' ? 'vrije aanzet' : 'rechte aanzet');
    const calc = wallpaperRolls(m, [{ name: face.name, width: face.length, height: face.height, stripStart: finish.stripStart ?? 0, openings: face.openings }]);
    if (!calc.missing.length) parts.push(`${calc.strips.length} banen · ${calc.rolls} ${calc.rolls === 1 ? 'rol' : 'rollen'} voor dit vlak`);
  }
  return parts.join(' · ');
}
