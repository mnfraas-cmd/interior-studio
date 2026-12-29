import { useEffect } from 'react';
import { X } from 'lucide-react';
import { useDrawStore } from '../store/drawStore';
import { useStatusStore } from '../store/projectActions';
import { useProjectStore } from '../store/projectStore';
import { useUiStore, type Tool, type WallDisplay } from '../store/uiStore';
import { useVisualStore, type Quality } from '../store/visualStore';
import { CameraFrame } from './visual/CameraFrame';

const HINTS: Partial<Record<Tool, string>> = {
  wall: 'Klik het beginpunt, daarna punt na punt · typ een maat + Enter voor een exacte lengte · dubbelklik of Esc om te stoppen',
  rect: 'Klik twee tegenoverliggende hoeken · maakt vier muren en een vloer',
  door: 'Klik op een muur om een deur te plaatsen',
  window: 'Klik op een muur om een raam te plaatsen',
  passage: 'Klik op een muur om een doorgang te plaatsen',
  area: 'Klik de hoekpunten · klik het eerste punt, dubbelklik of Enter om te sluiten',
  dimension: 'Klik begin- en eindpunt van de maatlijn',
  calibrate: 'Klik twee punten op de onderlegger waarvan je de werkelijke afstand weet',
  pan: 'Sleep om te pannen · scroll om te zoomen',
  place: 'Klik in de woning om het product te plaatsen · in de buurt van een muur komt het er strak tegenaan · Esc annuleert',
  paint: 'Klik op een wandzijde, vloer, plafond, maatwerkobject of meubelonderdeel om het materiaal aan te brengen · Esc stopt',
};

const QUALITY: { id: Quality; label: string; tip: string }[] = [
  { id: 'design', label: 'Ontwerpen', tip: 'Snel en gelijkmatig verlicht, zonder schaduwen' },
  { id: 'realistic', label: 'Realistisch', tip: 'Zon door de ramen, kunstlicht, schaduwen, reflecties en ambient occlusion' },
  { id: 'render', label: 'Renderen', tip: 'Een afbeelding op hoge resolutie maken' },
];

const DISPLAY: { id: WallDisplay; label: string; tip: string }[] = [
  { id: 'full', label: 'Volledig', tip: 'Alle muren op volle hoogte' },
  { id: 'cutaway', label: 'Doorkijk', tip: 'Muren tussen jou en het kijkpunt worden laag, zodat je naar binnen kijkt' },
  { id: 'low', label: 'Laag', tip: 'Alle muren op 90 cm, zoals een maquette' },
];

export function ViewToolbar() {
  const viewMode = useUiStore((s) => s.viewMode);
  const setViewMode = useUiStore((s) => s.setViewMode);
  const tool = useUiStore((s) => s.tool);
  const axesVisible = useUiStore((s) => s.axesVisible);
  const wallDisplay = useUiStore((s) => s.wallDisplay);
  const setWallDisplay = useUiStore((s) => s.setWallDisplay);
  const typed = useDrawStore((s) => s.typed);
  const drawing = useDrawStore((s) => s.points.length > 0);
  const unit = useProjectStore((s) => s.project.settings.displayUnit);
  const message = useStatusStore((s) => s.message);
  const wallSelected = useProjectStore((s) => {
    const id = useUiStore.getState().selectedId;
    return !!id && s.project.elements.some((e) => e.id === id && e.type === 'wall');
  });
  useUiStore((s) => s.selectedId);
  const quality = useVisualStore((s) => s.quality);
  const navigation = useVisualStore((s) => s.navigation);
  const cameraName = useProjectStore((s) => s.project.cameras.find((c) => c.id === useVisualStore.getState().activeCameraId)?.name);
  useVisualStore((s) => s.activeCameraId);

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => useStatusStore.getState().setMessage(null), 6000);
    return () => clearTimeout(t);
  }, [message]);

  const hint =
    HINTS[tool] ??
    (viewMode === '2d'
      ? 'Klik om te selecteren · sleep om te verplaatsen · sleep leeg vlak om te pannen · scroll om te zoomen'
      : 'Klik een wandvlak om het te selecteren · sleep leeg vlak om te draaien · rechts om te pannen');

  return (
    <>
      <div className="view-toolbar">
        <div className="segmented" role="group" aria-label="Weergave">
          <button type="button" aria-pressed={viewMode === '2d'} onClick={() => setViewMode('2d')} data-tip="Orthografisch bovenaanzicht  2">2D</button>
          <button type="button" aria-pressed={viewMode === '3d'} onClick={() => setViewMode('3d')} data-tip="Perspectiefweergave  3">3D</button>
          <button
            type="button"
            disabled={!wallSelected}
            onClick={() => {
              const ui = useUiStore.getState();
              if (ui.selectedId) ui.openWallView(ui.selectedId, ui.selectedFace ?? 'left');
            }}
            data-tip={wallSelected ? 'Wandaanzicht: de geselecteerde wandzijde recht van voren  4' : 'Wandaanzicht\nSelecteer eerst een muur of wandzijde'}
          >
            Wand
          </button>
        </div>
        {viewMode === '3d' && (
          <div className="segmented" role="group" aria-label="Kwaliteit">
            {QUALITY.map((q) => (
              <button
                key={q.id}
                type="button"
                aria-pressed={quality === q.id}
                onClick={() => {
                  useVisualStore.getState().setQuality(q.id);
                  if (q.id === 'render') useUiStore.getState().setDialog('render');
                }}
                data-tip={q.tip}
              >
                {q.label}
              </button>
            ))}
          </div>
        )}
        {viewMode === '3d' && navigation === 'orbit' && (
          <div className="segmented" role="group" aria-label="Muurweergave">
            {DISPLAY.map((d) => (
              <button key={d.id} type="button" aria-pressed={wallDisplay === d.id} onClick={() => setWallDisplay(d.id)} data-tip={d.tip}>
                {d.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {(tool === 'wall' || tool === 'dimension' || tool === 'area') && drawing && (
        <div className="typed-length" aria-live="polite">
          Lengte: <strong>{typed || '…'}</strong> {unit}
          <span className="muted"> · typ cijfers, Enter plaatst</span>
        </div>
      )}
      {message && (
        <div className="toast" role="status">
          {message}
          <button type="button" aria-label="Sluiten" onClick={() => useStatusStore.getState().setMessage(null)}>
            <X size={13} />
          </button>
        </div>
      )}
      {axesVisible && (
        <div className="axis-legend" aria-hidden>
          <span className="x">X breedte</span>
          {viewMode === '3d' && <span className="y">Y hoogte</span>}
          <span className="z">Z diepte</span>
        </div>
      )}
      {viewMode === '3d' && navigation !== 'orbit' && (
        <div className="nav-banner" role="status">
          {navigation === 'walk' ? (
            <span>
              <strong>Rondlopen</strong> · sleep om te kijken · W A S D of pijltjes om te lopen · Shift sneller · Q/E omlaag/omhoog kijken · Esc stopt
            </span>
          ) : (
            <span>
              <strong>Camera:</strong> {cameraName ?? 'onbekend'}
            </span>
          )}
          <button type="button" className="btn small" onClick={() => useVisualStore.getState().setNavigation('orbit')}>
            Terug naar vrije weergave
          </button>
        </div>
      )}
      {viewMode === '3d' && navigation === 'camera' && <CameraFrame />}
      <div className="view-hint">{hint}</div>
    </>
  );
}
