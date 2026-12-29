import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { daylightFactor, directSunFactor, sunKelvin, windowPortals } from '../core/daylight';
import { elementBounds, unionBounds } from '../core/geometry';
import { kelvinToHex } from '../core/lightColor';
import { sunDirection, sunPosition } from '../core/sun';
import { LUMEN_SCALE, lightCandela, resolveLight, type LightElement } from '../model/lighting';
import type { FurnitureElement } from '../model/types';
import { useProjectStore } from '../store/projectStore';
import { useUiStore } from '../store/uiStore';
import { PERF_SETTINGS, useVisualStore } from '../store/visualStore';
import { useFloorScene } from './sceneData';
import { useRenderStore } from '../store/renderStore';
import { VIEW_COLORS } from './theme';

let areaLibReady = false;

/** Maximaal aantal kunstlichten met schaduw tegelijk (puntlichtschaduw kost zes renders per lamp). */
export const MAX_SHADOW_LIGHTS = 4;

/**
 * Verlichting van de werkruimte.
 * - Ontwerpen: vaste, gelijkmatige verlichting (snel, geen schaduwen).
 * - Realistisch en Renderen: zon met schaduw (alleen door ramen naar binnen, dankzij een
 *   onzichtbaar dak dat schaduw werpt), hemellicht door ramen (vlaklichten), kunstlicht met
 *   kleurtemperatuur, omgevingsreflecties en toonweergave.
 * Dit is rasterweergave met benaderingen, geen natuurkundige lichtsimulatie: licht kaatst
 * niet echt van wand naar wand; indirect licht wordt benaderd met zwak omgevingslicht.
 */
export function SceneLighting() {
  const quality = useVisualStore((s) => s.quality);
  const is2d = useUiStore((s) => s.viewMode === '2d');
  if (quality === 'design' || is2d) return <DesignLights is2d={is2d} />;
  return <RealisticLights />;
}

function DesignLights({ is2d }: { is2d: boolean }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    gl.shadowMap.enabled = false;
    gl.toneMapping = THREE.NoToneMapping;
    gl.toneMappingExposure = 1;
    scene.environment = null;
    scene.background = new THREE.Color(VIEW_COLORS.background);
  }, [gl, scene]);
  return (
    <>
      <hemisphereLight args={['#ffffff', '#d9d2c5', is2d ? 1.6 : 0.9]} />
      <directionalLight position={[6, 12, 8]} intensity={is2d ? 0.4 : 1.5} />
      <directionalLight position={[-8, 6, -4]} intensity={is2d ? 0 : 0.55} />
    </>
  );
}

function useEnvironmentMap(): THREE.Texture | null {
  const gl = useThree((s) => s.gl);
  return useMemo(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    return env;
  }, [gl]);
}

function RealisticLights() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const invalidate = useThree((s) => s.invalidate);
  const exposure = useVisualStore((s) => s.exposure);
  const perf = PERF_SETTINGS[useVisualStore((s) => s.perf)];
  const sun = useProjectStore((s) => s.project.sun);
  const lights = useProjectStore((s) => s.project.lights);
  const allElements = useProjectStore((s) => s.project.elements);
  const { elements, floor } = useFloorScene();
  const env = useEnvironmentMap();

  if (!areaLibReady) {
    RectAreaLightUniformsLib.init();
    areaLibReady = true;
  }

  const pos = useMemo(() => sunPosition(sun.date, sun.time, sun.latitude, sun.longitude), [sun.date, sun.time, sun.latitude, sun.longitude]);
  const day = sun.enabled ? daylightFactor(pos) : 0;
  const direct = sun.enabled && sun.sky === 'sunny' ? directSunFactor(pos) : 0;
  const bounds = useMemo(() => unionBounds(elements.map(elementBounds)) ?? { minX: -3, maxX: 3, minZ: -3, maxZ: 3 }, [elements]);
  const center = new THREE.Vector3((bounds.minX + bounds.maxX) / 2, floor.elevation, (bounds.minZ + bounds.maxZ) / 2);
  const radius = Math.max(3, Math.hypot(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2 + 1);
  const portals = useMemo(() => windowPortals(elements, floor.id), [elements, floor.id]);
  const roofY = floor.elevation + Math.max(2.2, floor.height) + 0.02;

  useEffect(() => {
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = THREE.PCFSoftShadowMap;
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = exposure;
    scene.environment = env;
    // Reflecties: overdag sterker dan 's avonds.
    scene.environmentIntensity = 0.06 + 0.3 * day;
    // Wat je door de ramen ziet: daghemel of nacht.
    scene.background = new THREE.Color('#0b0f16').lerp(new THREE.Color(sun.sky === 'cloudy' ? '#d9dde2' : '#dce6f0'), day);
    invalidate();
    return () => {
      scene.environment = null;
    };
  }, [gl, scene, env, exposure, day, sun.sky, invalidate]);
  useEffect(() => () => env?.dispose(), [env]);

  const dir = sunDirection(pos, sun.northAngle);
  const sunRef = useRef<THREE.DirectionalLight>(null);
  useEffect(() => {
    const l = sunRef.current;
    if (!l) return;
    l.target.position.copy(center);
    l.target.updateMatrixWorld();
    const cam = l.shadow.camera;
    cam.left = -radius;
    cam.right = radius;
    cam.top = radius;
    cam.bottom = -radius;
    cam.near = 0.5;
    cam.far = radius * 4 + 20;
    cam.updateProjectionMatrix();
    l.shadow.needsUpdate = true;
  });

  const furniture = useMemo(
    () => new Map(allElements.filter((e): e is FurnitureElement => e.type === 'furniture').map((f) => [f.id, f])),
    [allElements],
  );
  const placed = useMemo(() => {
    let shadowBudget = MAX_SHADOW_LIGHTS;
    return lights
      .map((l) => ({ l, r: resolveLight(l, furniture) }))
      .filter((x): x is { l: LightElement; r: NonNullable<ReturnType<typeof resolveLight>> } => !!x.r && x.r.floorId === floor.id && x.l.spec.on)
      .map((x) => {
        const shadow = x.l.spec.castShadow && shadowBudget > 0;
        if (shadow) shadowBudget -= 1;
        return { ...x, shadow };
      });
  }, [lights, furniture, floor.id]);

  const skyHex = kelvinToHex(sun.sky === 'cloudy' ? 6800 : 7500);
  // Hemellicht door een raam: bewolkt is de hemel egaal en relatief helder, zonnig blauwer en zwakker.
  const portalLuminance = day * (sun.sky === 'cloudy' ? 1.1 : 0.75) * sun.strength;
  const sunIntensity = 3.2 * direct * sun.strength;
  (window as unknown as { __dbg: unknown[] }).__dbg = [...((window as unknown as { __dbg?: unknown[] }).__dbg ?? []), { north: sun.northAngle, dir, int: sunIntensity }];

  return (
    <>
      {/* Zwak omgevingslicht: benadering van licht dat via wanden en plafond terugkaatst. */}
      <hemisphereLight args={[skyHex, '#8a7d6c', 0.04 + 0.16 * day]} />
      {sunIntensity > 0.001 && (
        <directionalLight
          ref={sunRef}
          position={[center.x + dir[0] * radius * 2, center.y + dir[1] * radius * 2, center.z + dir[2] * radius * 2]}
          intensity={sunIntensity}
          color={kelvinToHex(sunKelvin(pos))}
          castShadow
          shadow-mapSize-width={perf.shadowMap}
          shadow-mapSize-height={perf.shadowMap}
          shadow-bias={-0.0003}
          shadow-normalBias={0.03}
          shadow-radius={3}
        />
      )}
      {/* Onzichtbaar dak: werpt wel schaduw, zodat de zon alleen door ramen naar binnen schijnt. */}
      {sunIntensity > 0.001 && (
        <mesh position={[center.x, roofY, center.z]} rotation={[-Math.PI / 2, 0, 0]} castShadow userData={{ shadowCaster: true }}>
          <planeGeometry args={[bounds.maxX - bounds.minX + 0.6, bounds.maxZ - bounds.minZ + 0.6]} />
          <meshBasicMaterial colorWrite={false} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      )}
      {portalLuminance > 0.001 &&
        portals.map((p) => (
          <WindowLight key={p.openingId} portal={p} y={floor.elevation + p.centerY} luminance={portalLuminance} color={skyHex} />
        ))}
      {placed.map(({ l, r, shadow }) => (
        <ArtificialLight key={l.id} light={l} position={[r.position.x, floor.elevation + r.elevation, r.position.z]} yaw={r.yaw} shadow={shadow} />
      ))}
    </>
  );
}

function WindowLight({ portal, y, luminance, color }: { portal: ReturnType<typeof windowPortals>[number]; y: number; luminance: number; color: string }) {
  const ref = useRef<THREE.RectAreaLight>(null);
  useEffect(() => {
    ref.current?.lookAt(portal.center.x + portal.inward.x, y, portal.center.z + portal.inward.z);
  });
  return <rectAreaLight ref={ref} position={[portal.center.x, y, portal.center.z]} width={portal.width} height={portal.height} intensity={luminance} color={color} />;
}

function lightDirection(pitch: number, yaw: number): THREE.Vector3 {
  const p = (pitch * Math.PI) / 180;
  const y = (yaw * Math.PI) / 180;
  return new THREE.Vector3(Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p));
}

function ArtificialLight({ light, position, yaw, shadow }: { light: LightElement; position: [number, number, number]; yaw: number; shadow: boolean }) {
  const s = light.spec;
  const color = s.color ?? kelvinToHex(s.kelvin);
  const spotRef = useRef<THREE.SpotLight>(null);
  const areaRef = useRef<THREE.RectAreaLight>(null);
  const d = lightDirection(s.pitch, yaw);
  useEffect(() => {
    if (spotRef.current) {
      spotRef.current.target.position.set(position[0] + d.x, position[1] + d.y, position[2] + d.z);
      spotRef.current.target.updateMatrixWorld();
    }
    areaRef.current?.lookAt(position[0] + d.x, position[1] + d.y, position[2] + d.z);
  });
  const rendering = useRenderStore((st) => st.status === 'rendering');
  // Een klein lichtpunt om te zien waar de lamp zit; niet in een render (daar hoort het armatuur zelf).
  const bulb = rendering || light.furnitureId ? null : (
    <mesh position={position} userData={{ noShadow: true, lightId: light.id }}>
      <sphereGeometry args={[s.kind === 'strip' || s.kind === 'indirect' ? 0.008 : 0.018, 12, 8]} />
      <meshBasicMaterial color={color} toneMapped={false} />
    </mesh>
  );
  if (s.kind === 'strip' || s.kind === 'indirect') {
    const w = Math.max(0.2, s.length || 1);
    const h = 0.03;
    const luminance = (s.lumen * LUMEN_SCALE) / (Math.PI * w * h);
    return (
      <>
        <rectAreaLight ref={areaRef} position={position} width={w} height={h} intensity={luminance} color={color} />
        {bulb}
      </>
    );
  }
  const cd = lightCandela(s);
  if (s.kind === 'spot' || s.kind === 'wall') {
    return (
      <>
        <spotLight
          ref={spotRef}
          position={position}
          intensity={cd}
          color={color}
          angle={(Math.min(170, s.beamAngle) * Math.PI) / 360}
          penumbra={0.45}
          decay={2}
          distance={0}
          castShadow={shadow}
          shadow-mapSize-width={1024}
          shadow-mapSize-height={1024}
          shadow-bias={-0.0004}
          shadow-normalBias={0.02}
        />
        {bulb}
      </>
    );
  }
  return (
    <>
      <pointLight position={position} intensity={cd} color={color} decay={2} distance={0} castShadow={shadow} shadow-mapSize-width={512} shadow-mapSize-height={512} shadow-bias={-0.0005} shadow-normalBias={0.02} />
      {bulb}
    </>
  );
}

/**
 * Schaduwinstellingen per object in de realistische weergave: alles werpt en ontvangt schaduw,
 * behalve glas, doorzichtige materialen, hulplijnen en lampbolletjes.
 */
export function ShadowFlags() {
  const quality = useVisualStore((s) => s.quality);
  const scene = useThree((s) => s.scene);
  useFrame(() => {
    const on = quality !== 'design';
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (m.userData.shadowCaster) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const see = mats.every((x) => x && !(x as THREE.MeshPhysicalMaterial).transmission && x.opacity > 0.6 && !(x as THREE.MeshBasicMaterial).isMeshBasicMaterial);
      m.castShadow = on && see && !m.userData.noShadow;
      m.receiveShadow = on && !(mats[0] as THREE.MeshBasicMaterial)?.isMeshBasicMaterial;
    });
  }, -2);
  return null;
}
