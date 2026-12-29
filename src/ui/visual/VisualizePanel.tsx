import { useEffect, useState } from 'react';
import { Camera, Copy, Eye, Footprints, Image as ImageIcon, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { getAssetUrl } from '../../persistence/assetCache';
import { useVisualiseStore } from '../ai/VisualiseDialog';
import { createId } from '../../core/ids';
import { interiorPoint } from '../../core/polygon';
import { CAMERA_ASPECTS, fovToFocal, type CameraAspect, type SavedCamera } from '../../model/lighting';
import { useProjectStore } from '../../store/projectStore';
import { useActiveFloor } from '../../store/selectors';
import { useUiStore } from '../../store/uiStore';
import { useVisualStore } from '../../store/visualStore';
import { getViewportApi } from '../../viewport/viewportApi';
import { IconButton } from '../IconButton';
import { InfoTip } from '../InfoTip';
import { LengthInput } from '../LengthInput';
import { PerfSelect } from './LightingPanel';
import { GpuInfo } from './GpuInfo';

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Visualiseren: camerastandpunten, rondlopen, renderen en prestaties. */
export function VisualizePanel() {
  const cameras = useProjectStore((s) => s.project.cameras);
  const floor = useActiveFloor();
  const navigation = useVisualStore((s) => s.navigation);
  const activeId = useVisualStore((s) => s.activeCameraId);
  const speed = useVisualStore((s) => s.walkSpeed);
  const eye = useVisualStore((s) => s.eyeHeight);
  const [open, setOpen] = useState<string | null>(null);

  const ensure3d = () => {
    if (useUiStore.getState().viewMode !== '3d') useUiStore.getState().setViewMode('3d');
  };

  const saveCurrent = () => {
    const api = getViewportApi();
    if (!api || useUiStore.getState().viewMode === '2d') {
      ensure3d();
      return;
    }
    const pose = api.cameraPose();
    const cam: SavedCamera = {
      id: createId('cam'),
      name: `Camera ${cameras.length + 1}`,
      floorId: floor.id,
      position: [r1(pose.position[0] * 100) / 100, r1(pose.position[1] * 100) / 100, r1(pose.position[2] * 100) / 100],
      yaw: r1(pose.yaw),
      pitch: r1(pose.pitch),
      focalLength: Math.round(fovToFocal(pose.fov)),
      aspect: '16:9',
      verticalCorrection: false,
    };
    useProjectStore.getState().addCamera(cam);
    setOpen(cam.id);
  };

  const view = (c: SavedCamera) => {
    ensure3d();
    useVisualStore.getState().setNavigation('camera', c.id);
  };

  return (
    <>
      <div className="section">
        <h3 className="section-title">
          <Camera size={12} /> Camerastandpunten
          <InfoTip position="right" text="Sla de huidige 3D-weergave of je positie tijdens het rondlopen op als camera. Pas brandpuntsafstand, hoogte, beeldverhouding en verticale correctie aan. Camera's worden met het project opgeslagen." />
        </h3>
        <button type="button" className="btn small primary wide" onClick={saveCurrent}>
          <Camera size={13} /> Huidige weergave opslaan
        </button>
        {cameras.length === 0 && <p className="muted small">Nog geen camera's.</p>}
        <ul className="camera-list">
          {cameras.map((c) => (
            <li key={c.id} className={activeId === c.id && navigation === 'camera' ? 'on' : ''}>
              <div className="cam-head">
                <button type="button" className="cam-name" onClick={() => setOpen(open === c.id ? null : c.id)} aria-expanded={open === c.id}>
                  {c.name}
                  <span className="muted"> · {c.focalLength} mm · {CAMERA_ASPECTS.find((a) => a.id === c.aspect)?.label}</span>
                </button>
                <IconButton tip="Bekijken" tipPos="top" onClick={() => view(c)}>
                  <Eye size={13} />
                </IconButton>
                <IconButton tip="Dupliceren" tipPos="top" onClick={() => useProjectStore.getState().addCamera({ ...structuredClone(c), id: createId('cam'), name: `${c.name} (kopie)` })}>
                  <Copy size={13} />
                </IconButton>
                <IconButton
                  tip="Verwijderen"
                  tipPos="top"
                  onClick={() => {
                    if (activeId === c.id) useVisualStore.getState().setNavigation('orbit');
                    useProjectStore.getState().removeCamera(c.id);
                  }}
                >
                  <Trash2 size={13} />
                </IconButton>
              </div>
              {open === c.id && <CameraEditor camera={c} />}
            </li>
          ))}
        </ul>
      </div>

      <div className="section">
        <h3 className="section-title">
          <Footprints size={12} /> Rondlopen
        </h3>
        <button
          type="button"
          className="btn small wide"
          onClick={() => {
            ensure3d();
            const sel = useProjectStore.getState().project.elements.find((e) => e.id === useUiStore.getState().selectedId);
            setTimeout(() => getViewportApi()?.startWalk(sel?.type === 'area' ? interiorPoint(sel.points) : undefined), 50);
          }}
          disabled={navigation === 'walk'}
        >
          <Footprints size={13} /> Rondlopen starten
        </button>
        <p className="muted small">Start in de geselecteerde ruimte (of in het midden van de weergave). Sleep om te kijken, W A S D of de pijltjes om te lopen. Muren houden je tegen, deuren niet. Esc brengt je terug.</p>
        <div className="field-row">
          <label>Snelheid</label>
          <input type="range" min={0.5} max={4} step={0.1} value={speed} onChange={(e) => useVisualStore.getState().setWalkSpeed(Number(e.target.value))} aria-label="Loopsnelheid" />
          <span className="mono">{speed.toFixed(1).replace('.', ',')} m/s</span>
        </div>
        <div className="field-row">
          <label>Ooghoogte</label>
          <LengthInput value={eye} min={0.5} max={2.2} onCommit={(v) => useVisualStore.getState().setEyeHeight(v)} ariaLabel="Ooghoogte" />
        </div>
        {navigation === 'walk' && (
          <button type="button" className="btn small wide" onClick={saveCurrent}>
            <Camera size={13} /> Deze plek als camera opslaan
          </button>
        )}
      </div>

      <div className="section">
        <h3 className="section-title">
          <ImageIcon size={12} /> Renderen
        </h3>
        <button type="button" className="btn small primary wide" onClick={() => {
          ensure3d();
          useUiStore.getState().setDialog('render');
        }}>
          <ImageIcon size={13} /> Afbeelding renderen…
        </button>
        <p className="muted small">Beeld op hoge resolutie met zachte schaduwen, anti-aliasing en nabewerking, als PNG of JPG.</p>
      </div>

      <SavedRendersSection />

      <div className="section">
        <h3 className="section-title">Prestaties</h3>
        <PerfSelect />
        <GpuInfo />
      </div>
    </>
  );
}

function CameraEditor({ camera: c }: { camera: SavedCamera }) {
  const update = (patch: Partial<SavedCamera>, label: string) => useProjectStore.getState().updateCamera(c.id, patch, label);
  return (
    <div className="cam-editor">
      <div className="field-row">
        <label>Naam</label>
        <input className="input text" value={c.name} onChange={(e) => update({ name: e.target.value }, 'Naam camera')} aria-label="Naam camera" />
      </div>
      <div className="field-row">
        <label>Brandpunt</label>
        <input type="range" min={12} max={85} step={1} value={c.focalLength} onChange={(e) => update({ focalLength: Number(e.target.value) }, 'Brandpuntsafstand')} aria-label="Brandpuntsafstand in mm" />
        <span className="mono">{c.focalLength} mm</span>
      </div>
      <div className="field-row">
        <label>Hoogte</label>
        <LengthInput value={c.position[1]} min={0.1} onCommit={(y) => update({ position: [c.position[0], y, c.position[2]] }, 'Camerahoogte')} ariaLabel="Camerahoogte" />
      </div>
      <div className="field-row">
        <label>X / Z</label>
        <LengthInput value={c.position[0]} onCommit={(x) => update({ position: [x, c.position[1], c.position[2]] }, 'Camerapositie')} ariaLabel="Camerapositie X" />
        <LengthInput value={c.position[2]} onCommit={(z) => update({ position: [c.position[0], c.position[1], z] }, 'Camerapositie')} ariaLabel="Camerapositie Z" />
      </div>
      <div className="field-row">
        <label>Richting</label>
        <input type="number" step={1} value={c.yaw} onChange={(e) => update({ yaw: Number(e.target.value) || 0 }, 'Kijkrichting')} aria-label="Kijkrichting (draaiing) in graden" />
        <input type="number" step={1} min={-89} max={89} value={c.pitch} onChange={(e) => update({ pitch: Math.max(-89, Math.min(89, Number(e.target.value) || 0)) }, 'Kanteling camera')} aria-label="Kanteling camera in graden" />
      </div>
      <div className="field-row">
        <label>Beeld</label>
        <select value={c.aspect} onChange={(e) => update({ aspect: e.target.value as CameraAspect }, 'Beeldverhouding')} aria-label="Beeldverhouding">
          {CAMERA_ASPECTS.map((a) => (
            <option key={a.id} value={a.id}>{a.label}</option>
          ))}
        </select>
      </div>
      <label className="check">
        <input type="checkbox" checked={c.verticalCorrection} onChange={(e) => update({ verticalCorrection: e.target.checked }, 'Verticale correctie')} /> Verticale lijnen recht (zoals een shift-objectief)
      </label>
      <button
        type="button"
        className="btn small"
        onClick={() => {
          const api = getViewportApi();
          if (!api) return;
          const pose = api.cameraPose();
          update({ position: [pose.position[0], pose.position[1], pose.position[2]], yaw: r1(pose.yaw), pitch: r1(pose.pitch) }, 'Camera bijwerken');
        }}
        data-tip="Neemt de positie en kijkrichting van de huidige weergave over"
      >
        <RefreshCw size={12} /> Bijwerken met huidige weergave
      </button>
    </div>
  );
}

/** Fase 8C: opgeslagen renders met hun herkomst; vanuit elke render een AI-visualisatie maken. */
function SavedRendersSection() {
  const renders = useProjectStore((s) => s.project.renders);
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    let alive = true;
    void Promise.all(renders.map(async (r) => [r.id, await getAssetUrl(r.assetId)] as const)).then((list) => alive && setUrls(Object.fromEntries(list.filter((x) => x[1]) as [string, string][])));
    return () => {
      alive = false;
    };
  }, [renders]);
  if (!renders.length) return null;
  const openAi = async (r: (typeof renders)[number]) => {
    const url = urls[r.id];
    if (!url) return;
    const blob = await (await fetch(url)).blob();
    useVisualiseStore.getState().open({ blob, name: r.name.replace(/ · AI-bewerkt.*$/, ''), width: r.width, height: r.height, cameraId: r.cameraId, renderId: r.ai ? r.ai.sourceRenderId : r.id, engine: r.engine });
  };
  return (
    <div className="section">
      <h3 className="section-title">Opgeslagen renders</h3>
      <ul className="saved-renders" data-testid="saved-renders">
        {[...renders].reverse().slice(0, 12).map((r) => (
          <li key={r.id}>
            {urls[r.id] ? <img src={urls[r.id]} alt="" /> : <span className="thumb-empty" />}
            <span className="sr-name">
              {r.name}
              <span className={`sr-tag${r.ai ? ' ai' : ''}`}>{r.ai ? 'AI-bewerkt' : r.engine === 'pathtrace' ? 'Path tracing' : 'Render'}</span>
            </span>
            {!r.ai && (
              <button type="button" className="btn small" onClick={() => void openAi(r)} aria-label={`${r.name} fotorealistisch maken met AI`}>
                <Sparkles size={12} /> AI
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
