import { useMemo } from 'react';
import { Canvas } from '@react-three/fiber';
import { Grid } from '@react-three/drei';
import { useProjectStore } from '../store/projectStore';
import { useUiStore } from '../store/uiStore';
import { AreaMesh } from './AreaMesh';
import { Axes } from './Axes';
import { BlockMesh } from './BlockMesh';
import { CameraRig } from './CameraRig';
import { CUT_WALL_HEIGHT, CutawayController, LOW_WALL_HEIGHT, useCutawayStore } from './Cutaway';
import { DimensionMesh } from './DimensionMesh';
import { FurnitureMesh } from './FurnitureMesh';
import { ClearanceLines, computeOverlaps } from './FurnitureOverlays';
import { GuideMesh } from './GuideMesh';
import { SelectionHandles } from './Handles';
import { OpeningMesh } from './OpeningMesh';
import { RoomMesh } from './RoomMesh';
import { FloorSceneContext, useFloorSceneData } from './sceneData';
import { VIEW_COLORS } from './theme';
import { ToolLayer } from './ToolLayer';
import { TransitionProfiles } from './TransitionProfiles';
import { UnderlayMesh } from './UnderlayMesh';
import { WallMesh } from './WallMesh';
import { SceneLighting, ShadowFlags } from './SceneLighting';
import { PostEffects } from './PostEffects';
import { LightMarkers } from './LightMarkers';
import { RenderEngine } from './RenderEngine';
import { PERF_SETTINGS, useVisualStore } from '../store/visualStore';

function Scene() {
  const scene = useFloorSceneData();
  const underlays = useProjectStore((s) => s.project.underlays);
  const gridSize = useProjectStore((s) => s.project.settings.gridSize);
  const gridVisible = useUiStore((s) => s.gridVisible);
  const axesVisible = useUiStore((s) => s.axesVisible);
  const is2d = useUiStore((s) => s.viewMode === '2d');
  const wallDisplay = useUiStore((s) => s.wallDisplay);
  const lowered = useCutawayStore((s) => s.lowered);
  const products = useProjectStore((s) => s.project.products);
  const overlapWarnings = useUiStore((s) => s.overlapWarnings);
  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const overlaps = useMemo(() => (overlapWarnings ? computeOverlaps(scene) : new Map<string, string[]>()), [scene, overlapWarnings]);
  const { floor } = scene;
  const quality = useVisualStore((s) => s.quality);

  const displayHeight = (id: string, height: number) => {
    if (is2d) return height;
    if (wallDisplay === 'low') return Math.min(height, LOW_WALL_HEIGHT);
    if (wallDisplay === 'cutaway' && lowered.has(id)) return Math.min(height, CUT_WALL_HEIGHT);
    return height;
  };

  return (
    <FloorSceneContext.Provider value={scene}>
      <color attach="background" args={[VIEW_COLORS.background]} />
      <SceneLighting />
      <ShadowFlags />
      <PostEffects />
      <LightMarkers />

      <CameraRig />
      <CutawayController />

      {underlays
        .filter((u) => u.floorId === floor.id)
        .map((u) => (
          <UnderlayMesh key={u.id} underlay={u} floorElevation={floor.elevation} />
        ))}

      {scene.elements.map((element) => {
        switch (element.type) {
          case 'room':
            return <RoomMesh key={element.id} room={element} floorElevation={floor.elevation} />;
          case 'block':
            return <BlockMesh key={element.id} block={element} floorElevation={floor.elevation} />;
          case 'area':
            return <AreaMesh key={element.id} area={element} floorElevation={floor.elevation} />;
          case 'dimension':
            return <DimensionMesh key={element.id} dim={element} floorElevation={floor.elevation} />;
          case 'guide':
            return <GuideMesh key={element.id} guide={element} floorElevation={floor.elevation} />;
          case 'furniture':
            return <FurnitureMesh key={element.id} furniture={element} product={productMap.get(element.productId)} floorElevation={floor.elevation} overlapping={overlaps.has(element.id)} />;
          default:
            return null;
        }
      })}

      {[...scene.geometries.values()].map((g) => {
        const h = displayHeight(g.wall.id, g.wall.height);
        return (
          <group key={g.wall.id}>
            <WallMesh geometry={g} floorElevation={floor.elevation} displayHeight={h} />
            {g.openings.map((span) => (
              <OpeningMesh key={span.opening.id} span={span} geometry={g} floorElevation={floor.elevation} displayHeight={h} />
            ))}
          </group>
        );
      })}

      <TransitionProfiles />
      <SelectionHandles />
      <ClearanceLines scene={scene} />
      <ToolLayer />

      {gridVisible && (quality === 'design' || is2d) && (
        <Grid
          position={[0, floor.elevation + 0.001, 0]}
          cellSize={gridSize}
          sectionSize={1}
          cellThickness={0.6}
          sectionThickness={1.1}
          cellColor={VIEW_COLORS.gridCell}
          sectionColor={VIEW_COLORS.gridSection}
          infiniteGrid
          fadeDistance={is2d ? 1000 : 80}
          fadeStrength={is2d ? 0 : 1.5}
          followCamera={false}
        />
      )}
      {axesVisible && <Axes elevation={floor.elevation} />}
      <RenderEngine />
    </FloorSceneContext.Provider>
  );
}

export function Viewport() {
  const select = useUiStore((s) => s.select);
  const dpr = PERF_SETTINGS[useVisualStore((s) => s.perf)].dpr;
  return (
    <Canvas
      shadows={false}
      frameloop="demand"
      dpr={[1, dpr]}
      gl={{ antialias: true, preserveDrawingBuffer: true }}
      onPointerMissed={(event) => {
        if (event.button === 0 && useUiStore.getState().tool === 'select') select(null);
      }}
    >
      <Scene />
    </Canvas>
  );
}
