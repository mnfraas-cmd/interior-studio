import { track } from './loadTracker';
import * as THREE from 'three';
import { herringboneRatio } from '../core/patterns';
import { GLOSS_ROUGHNESS, type Material } from '../model/materials';
import type { SurfaceFinish } from '../model/types';
import { getAssetUrl } from '../persistence/assetCache';
import { PERF_SETTINGS, useVisualStore } from '../store/visualStore';
import { createSurfaceUniforms, installSurfaceShader, type SurfaceUniforms } from './surfaceShader';

/**
 * Van een materiaal uit de bibliotheek naar een Three.js-materiaal op ware grootte.
 *
 * Kleurtexturen (basiskleur, varianten) worden als sRGB gelezen, technische texturen
 * (normal, roughness, metalness, AO, hoogte, alpha) lineair, zoals Three.js dat verwacht.
 */

export type SurfaceContext =
  /** Wandvlak: UV in meters, `origin` = UV-u van de linkerrand van het vlak. */
  | { kind: 'face'; origin: number }
  /** Vloer of plafond: UV = (x, −z) in meters. */
  | { kind: 'floor' }
  /** Object zonder fysieke UV's (meubel, maatwerk): box-projectie in meters. */
  | { kind: 'box' };

const textureCache = new Map<string, Promise<THREE.Texture | null>>();

function loadTexture(assetId: string, srgb: boolean): Promise<THREE.Texture | null> {
  const key = `${assetId}:${srgb ? 's' : 'l'}`;
  let p = textureCache.get(key);
  if (!p) {
    p = track(getAssetUrl(assetId).then(
      (url) =>
        new Promise<THREE.Texture | null>((resolve) => {
          if (!url) return resolve(null);
          new THREE.TextureLoader().load(
            url,
            (t) => {
              t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
              t.wrapS = THREE.RepeatWrapping;
              t.wrapT = THREE.RepeatWrapping;
              t.anisotropy = PERF_SETTINGS[useVisualStore.getState().perf].maxAnisotropy;
              t.needsUpdate = true;
              resolve(t);
            },
            undefined,
            () => resolve(null),
          );
        }),
    ));
    textureCache.set(key, p);
  }
  return p;
}

export const MODE = { tiled: 0, wallpaper: 1, mural: 2, layout: 3 } as const;

/** Welke weergavemodus hoort bij dit materiaal? */
export function surfaceMode(m: Material): number {
  if (m.category === 'mural' && m.mural?.totalWidth && m.mural.totalHeight) return MODE.mural;
  if (m.wallpaper && m.texture?.width && m.texture.height && (m.wallpaper.rollWidth || m.wallpaper.kind === 'strip')) return MODE.wallpaper;
  if (m.layout && m.layout.width > 0 && m.layout.length > 0) return MODE.layout;
  return MODE.tiled;
}

const STRUCTURES = { glad: 0, kalkverf: 1, stuc: 2, beton: 3, linnen: 4 } as const;

/** Zet de uniforms voor dit materiaal op dit oppervlak. */
export function applyUniforms(u: SurfaceUniforms, m: Material, finish: SurfaceFinish | null, ctx: SurfaceContext): void {
  const f = finish ?? { materialId: m.id, offsetU: 0, offsetV: 0, rotation: 0 };
  u.uBox.value = ctx.kind === 'box' ? 1 : 0;
  u.uOrigin.value = ctx.kind === 'face' ? ctx.origin : 0;
  u.uOffset.value.set(f.offsetU, f.offsetV);
  u.uRot.value = f.rotation;
  const mode = surfaceMode(m);
  u.uMode.value = mode;
  // Zonder bekende textuurmaat wordt de textuur niet getoond (zie applyMaps): geen verzonnen schaal.
  u.uTex.value.set(m.texture?.width ?? 1, m.texture?.height ?? 1);
  u.uStructure.value = m.paint ? STRUCTURES[m.paint.structure] : 0;
  if (mode === MODE.wallpaper && m.wallpaper) {
    const w = m.wallpaper;
    u.uRoll.value = w.rollWidth ?? m.texture?.width ?? 1;
    u.uStripStart.value = f.stripStart ?? 0;
    u.uDrop.value = w.offset;
    u.uMatch.value = w.match === 'offset' ? 1 : w.match === 'free' ? 2 : 0;
    u.uKind.value = w.kind === 'panel' ? 2 : w.kind === 'strip' ? 1 : 0;
    u.uDir.value = w.direction === 'horizontal' ? 1 : 0;
  }
  if (mode === MODE.mural && m.mural?.totalWidth && m.mural.totalHeight) {
    const s = f.muralScale ?? 1;
    u.uMural.value.set(f.muralX ?? 0, f.muralY ?? 0, m.mural.totalWidth * s, m.mural.totalHeight * s);
  }
  if (mode === MODE.layout && m.layout) {
    const l = m.layout;
    u.uUnit.value.set(l.width, l.length);
    u.uJoint.value = l.joint;
    u.uJointColor.value.set(l.jointColor);
    const pattern = { straight: 0, half: 1, herringbone: 2, chevron: 3, diagonal: 4, random: 5, basket: 6 }[l.pattern];
    u.uPattern.value = pattern;
    u.uAngle.value = l.angle;
    u.uBevel.value = l.bevel;
    u.uVar.value = l.colorVariation;
    u.uSeed.value = l.seed;
    u.uHbN.value = herringboneRatio(l).n;
    u.uFlip.value = l.unit === 'plank' ? 1 : 0;
    u.uColorCount.value = Math.min(8, l.colors.length);
    l.colors.slice(0, 8).forEach((c, i) => u.uColors.value[i].set(c));
    u.uVariantCount.value = 1 + Math.min(3, Math.max(0, l.variants.length - (m.texture ? 0 : 1)));
  } else {
    u.uColorCount.value = 0;
    u.uVariantCount.value = 1;
    u.uFlip.value = 0;
    u.uJoint.value = 0;
  }
}

/** Een levend Three.js-materiaal voor één oppervlak. Texturen worden asynchroon toegevoegd. */
export class SurfaceMaterialHandle {
  readonly material: THREE.MeshPhysicalMaterial;
  readonly uniforms = createSurfaceUniforms();
  private token = 0;

  constructor() {
    this.material = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.85 });
    installSurfaceShader(this.material, this.uniforms);
  }

  /** Werkt het materiaal bij; `onChange` wordt aangeroepen als texturen binnen zijn. */
  update(m: Material, finish: SurfaceFinish | null, ctx: SurfaceContext, onChange: () => void): void {
    const mat = this.material;
    applyUniforms(this.uniforms, m, finish, ctx);
    const s = m.surface;
    mat.roughness = s.gloss ? GLOSS_ROUGHNESS[s.gloss] : s.roughness;
    mat.metalness = s.metalness;
    mat.transmission = s.transmission;
    mat.thickness = s.transmission > 0 ? 0.006 : 0;
    mat.ior = s.ior ?? 1.5;
    mat.sheen = s.sheen ?? 0;
    mat.sheenRoughness = s.sheenRoughness ?? 0.5;
    // Fluweelglans in de tint van de stof (lichter), niet wit.
    mat.sheenColor.set(m.color).lerp(new THREE.Color('#ffffff'), 0.35);
    mat.clearcoat = s.clearcoat ?? 0;
    mat.clearcoatRoughness = 0.15;
    mat.opacity = s.opacity;
    mat.transparent = s.opacity < 1 || !!m.pbr.alpha;
    mat.normalScale.set(s.relief, s.relief);
    mat.bumpScale = s.relief * 0.03;
    mat.needsUpdate = true;

    const token = ++this.token;
    const scaleKnown = surfaceMode(m) !== MODE.tiled || (!!m.texture?.width && !!m.texture.height);
    const baseId = m.texture && scaleKnown ? m.texture.assetId : m.layout?.variants[0]?.assetId ?? null;
    const variants = (m.layout?.variants ?? []).filter((v) => v.assetId !== baseId).slice(0, 3);
    // Met een textuur bepaalt de textuur de kleur; anders de ingestelde (verf)kleur.
    mat.color.set(baseId ? '#ffffff' : m.color);
    const jobs: Promise<void>[] = [];
    const set = <K extends 'map' | 'normalMap' | 'roughnessMap' | 'metalnessMap' | 'aoMap' | 'bumpMap' | 'alphaMap'>(key: K, id: string | null | undefined, srgb: boolean) => {
      if (!id) {
        mat[key] = null;
        return;
      }
      jobs.push(
        loadTexture(id, srgb).then((t) => {
          if (token !== this.token) return;
          mat[key] = t;
          if (t && m.wallpaper?.kind === 'panel') {
            t.wrapS = THREE.ClampToEdgeWrapping;
            t.wrapT = THREE.ClampToEdgeWrapping;
          }
        }),
      );
    };
    // De PBR-maps hebben dezelfde fysieke maat als de basistextuur en volgen dus dezelfde UV's.
    set('map', baseId, true);
    set('normalMap', m.pbr.normal?.assetId, false);
    set('roughnessMap', m.pbr.roughness?.assetId, false);
    set('metalnessMap', m.pbr.metalness?.assetId, false);
    set('aoMap', m.pbr.ao?.assetId, false);
    set('bumpMap', m.pbr.height?.assetId, false);
    set('alphaMap', m.pbr.alpha?.assetId, false);
    const slots = [this.uniforms.uVariant1, this.uniforms.uVariant2, this.uniforms.uVariant3];
    slots.forEach((slot, i) => {
      const v = variants[i];
      slot.value = null;
      if (v) jobs.push(loadTexture(v.assetId, true).then((t) => void (token === this.token && (slot.value = t))));
    });
    this.uniforms.uVariantCount.value = 1 + variants.length;
    if (jobs.length) {
      void Promise.all(jobs).then(() => {
        if (token !== this.token) return;
        mat.needsUpdate = true;
        onChange();
      });
    }
  }

  dispose(): void {
    this.token += 1;
    this.material.dispose();
  }
}
