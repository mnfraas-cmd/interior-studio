import * as THREE from 'three';

/**
 * Shader-uitbreiding voor materialen op ware grootte.
 *
 * De geometrie levert UV-coördinaten in meters (wandvlakken: u langs de muur, v omhoog;
 * vloeren: x en −z). Deze uitbreiding rekent daaruit per pixel de plek in de textuur uit:
 *
 *  - modus 0: gewone herhalende textuur met een fysieke maat;
 *  - modus 1: behang, per baan (rolbreedte) met eigen verspringing;
 *  - modus 2: fotobehang (niet-herhalend, op een vaste plek);
 *  - modus 3: tegels of planken met voeg, legpatroon en reproduceerbare variatie.
 *
 * De formules zijn gelijk aan die in core/wallpaper.ts en core/patterns.ts (getest).
 * Textuurafgeleiden worden analytisch bepaald (textureGrad), zodat naden tussen banen of
 * planken geen mipmap-randen geven.
 *
 * Meubels hebben geen fysieke UV's: daar wordt per vlak geprojecteerd vanuit het object
 * (box-projectie in meters, uBox = 1).
 */

export const SURFACE_PROGRAM_KEY = 'interior-studio-surface-v1';

export interface SurfaceUniforms {
  [key: string]: THREE.IUniform;
  uMode: THREE.IUniform<number>;
  uBox: THREE.IUniform<number>;
  uOrigin: THREE.IUniform<number>;
  uOffset: THREE.IUniform<THREE.Vector2>;
  uRot: THREE.IUniform<number>;
  uTex: THREE.IUniform<THREE.Vector2>;
  uRoll: THREE.IUniform<number>;
  uStripStart: THREE.IUniform<number>;
  uDrop: THREE.IUniform<number>;
  uMatch: THREE.IUniform<number>;
  uKind: THREE.IUniform<number>;
  uDir: THREE.IUniform<number>;
  uSeed: THREE.IUniform<number>;
  uMural: THREE.IUniform<THREE.Vector4>;
  uUnit: THREE.IUniform<THREE.Vector2>;
  uJoint: THREE.IUniform<number>;
  uJointColor: THREE.IUniform<THREE.Color>;
  uPattern: THREE.IUniform<number>;
  uAngle: THREE.IUniform<number>;
  uBevel: THREE.IUniform<number>;
  uVar: THREE.IUniform<number>;
  uHbN: THREE.IUniform<number>;
  uColorCount: THREE.IUniform<number>;
  uColors: THREE.IUniform<THREE.Color[]>;
  uVariantCount: THREE.IUniform<number>;
  uVariant1: THREE.IUniform<THREE.Texture | null>;
  uVariant2: THREE.IUniform<THREE.Texture | null>;
  uVariant3: THREE.IUniform<THREE.Texture | null>;
  uFlip: THREE.IUniform<number>;
  uStructure: THREE.IUniform<number>;
}

export function createSurfaceUniforms(): SurfaceUniforms {
  return {
    uMode: { value: 0 },
    uBox: { value: 0 },
    uOrigin: { value: 0 },
    uOffset: { value: new THREE.Vector2() },
    uRot: { value: 0 },
    uTex: { value: new THREE.Vector2(1, 1) },
    uRoll: { value: 0.53 },
    uStripStart: { value: 0 },
    uDrop: { value: 0 },
    uMatch: { value: 0 },
    uKind: { value: 0 },
    uDir: { value: 0 },
    uSeed: { value: 1 },
    uMural: { value: new THREE.Vector4(0, 0, 1, 1) },
    uUnit: { value: new THREE.Vector2(0.2, 0.2) },
    uJoint: { value: 0 },
    uJointColor: { value: new THREE.Color('#b9b4ab') },
    uPattern: { value: 0 },
    uAngle: { value: 0 },
    uBevel: { value: 0 },
    uVar: { value: 0 },
    uHbN: { value: 4 },
    uColorCount: { value: 0 },
    uColors: { value: Array.from({ length: 8 }, () => new THREE.Color()) },
    uVariantCount: { value: 1 },
    uVariant1: { value: null },
    uVariant2: { value: null },
    uVariant3: { value: null },
    uFlip: { value: 0 },
    uStructure: { value: 0 },
  };
}

const VERTEX_PARS = /* glsl */ `
varying vec2 vPhysUv;
varying vec3 vBoxPos;
varying vec3 vBoxNormal;
`;

const VERTEX_MAIN = /* glsl */ `
vPhysUv = uv;
// Objectcoördinaten op ware grootte (schaal uit de modelmatrix), voor box-projectie op meubels.
vec3 isScale = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
vBoxPos = position * isScale;
vBoxNormal = normal;
`;

export const FRAGMENT_PARS = /* glsl */ `
uniform int uMode;
uniform int uBox;
uniform float uOrigin;
uniform vec2 uOffset;
uniform float uRot;
uniform vec2 uTex;
uniform float uRoll;
uniform float uStripStart;
uniform float uDrop;
uniform int uMatch;
uniform int uKind;
uniform int uDir;
uniform int uSeed;
uniform vec4 uMural;
uniform vec2 uUnit;
uniform float uJoint;
uniform vec3 uJointColor;
uniform int uPattern;
uniform float uAngle;
uniform float uBevel;
uniform float uVar;
uniform float uHbN;
uniform int uColorCount;
uniform vec3 uColors[8];
uniform int uVariantCount;
uniform sampler2D uVariant1;
uniform sampler2D uVariant2;
uniform sampler2D uVariant3;
uniform int uFlip;
uniform int uStructure;
varying vec2 vPhysUv;
varying vec3 vBoxPos;
varying vec3 vBoxNormal;

vec2 patUv;
vec2 patDx;
vec2 patDy;
vec2 patTbnUv;
float patMask;
float patJoint;
float patShade;
int patVariant;

// Zelfde hash als core/patterns.ts (hash2): reproduceerbaar, geen ruis die bij elke weergave verandert.
float isHash(int a, int b, int seed) {
  uint h = (uint(a) * 374761393u) ^ (uint(b) * 668265263u) ^ (uint(seed) * 2246822519u);
  h = (h ^ (h >> 13u)) * 1274126177u;
  h ^= h >> 16u;
  return float(h) / 4294967296.0;
}

vec2 isRot(vec2 p, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec2(p.x * c - p.y * s, p.x * s + p.y * c);
}

mat2 isRotM(float a) {
  float c = cos(a);
  float s = sin(a);
  // kolomvolgorde: isRotM(a) * p == isRot(p, a)
  return mat2(c, s, -s, c);
}

float isMod(float a, float b) { return a - b * floor(a / b); }

// Waardegeruis voor gesimuleerde verfstructuren (kalkverf, stuc, beton).
float isNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = isHash(int(i.x), int(i.y), 91);
  float b = isHash(int(i.x) + 1, int(i.y), 91);
  float c = isHash(int(i.x), int(i.y) + 1, 91);
  float d = isHash(int(i.x) + 1, int(i.y) + 1, 91);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float isFbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * isNoise(p); p *= 2.03; a *= 0.5; }
  return v;
}

vec2 isPhys() {
  if (uBox == 1) {
    vec3 n = abs(vBoxNormal);
    if (n.x >= n.y && n.x >= n.z) return vec2(vBoxPos.z * sign(vBoxNormal.x), vBoxPos.y);
    if (n.z >= n.y) return vec2(-vBoxPos.x * sign(vBoxNormal.z), vBoxPos.y);
    return vec2(vBoxPos.x, -vBoxPos.z);
  }
  return vPhysUv - vec2(uOrigin, 0.0);
}

// Tegels en planken; gelijk aan cellAt() in core/patterns.ts.
void isLayout(vec2 phys) {
  float W = uUnit.x;
  float L = uUnit.y;
  float J = uJoint;
  float extra = uPattern == 4 ? 0.78539816339 : 0.0;
  float ang = uAngle + uRot + extra;
  vec2 q = isRot(phys, -ang);
  mat2 R = isRotM(-ang);
  float pl = L + J;
  float pw = W + J;
  vec2 id = vec2(0.0);
  float along = 0.0;
  float across = 0.0;
  float len = L;
  bool turned = false;
  bool joint = false;
  mat2 M = mat2(1.0); // afgeleide van (along, across) naar q

  if (uPattern == 2) {
    // Visgraat (zie herringboneRatio): rooster a·(1,1) + b·(n,−n) in eenheden van (breedte + voeg).
    float n = uHbN;
    float X = q.x / pw;
    float Y = q.y / pw;
    float b0 = floor((X - Y) / (2.0 * n));
    bool found = false;
    len = n * pw - J;
    for (int db = -1; db <= 1; db++) {
      if (found) continue;
      float bb = b0 + float(db);
      float ah = floor(Y + bb * n);
      float hx = X - (ah + bb * n);
      float hy = Y - (ah - bb * n);
      if (hx >= 0.0 && hx < n && hy >= 0.0 && hy < 1.0) {
        found = true;
        id = vec2(ah * 2.0, bb);
        along = hx * pw;
        across = hy * pw;
        M = mat2(1.0);
      } else {
        float av = floor(X - bb * n);
        float vx = X - (av + bb * n);
        float vy = Y - (av - bb * n) - 1.0;
        if (vx >= 0.0 && vx < 1.0 && vy >= 0.0 && vy < n) {
          found = true;
          turned = true;
          id = vec2(av * 2.0 + 1.0, bb);
          along = vy * pw;
          across = vx * pw;
          M = mat2(0.0, 1.0, 1.0, 0.0);
        }
      }
    }
    joint = !found || along > len || across > W;
  } else if (uPattern == 6) {
    // Blokverband: blokken van n planken, om en om liggend en staand.
    float n = uHbN;
    float X = q.x / pw;
    float Y = q.y / pw;
    float bx = floor(X / n);
    float by = floor(Y / n);
    float lx = X - bx * n;
    float ly = Y - by * n;
    turned = isMod(bx + by, 2.0) > 0.5;
    float a = turned ? ly : lx;
    float c = turned ? lx : ly;
    float k = floor(c);
    len = n * pw - J;
    along = a * pw;
    across = (c - k) * pw;
    id = vec2(bx * 97.0 + k, by);
    M = turned ? mat2(0.0, 1.0, 1.0, 0.0) : mat2(1.0);
    joint = along > len || across > W;
  } else if (uPattern == 3) {
    // Hongaarse punt
    float s2 = 0.70710678118;
    float colW = L * s2;
    float col = floor(q.x / colW);
    float lx = q.x - col * colW;
    bool even = isMod(col, 2.0) < 0.5;
    float t = even ? lx : colW - lx;
    float yy = q.y - t;
    float rowPitch = pw / s2;
    float row = floor(yy / rowPitch);
    across = (yy - row * rowPitch) * s2;
    along = t / s2;
    id = vec2(col, row);
    turned = !even;
    float sx = even ? 1.0 : -1.0;
    M = mat2(sx / s2, -sx * s2, 0.0, s2);
    joint = across > W || lx < J * 0.5 || lx > colW - J * 0.5;
  } else {
    float row = floor(q.y / pw);
    float shift = 0.0;
    if (uPattern == 1 && isMod(row, 2.0) > 0.5) shift = pl * 0.5;
    if (uPattern == 5) shift = isHash(int(row), 7, uSeed) * pl;
    float xs = q.x + shift;
    float col = floor(xs / pl);
    along = xs - col * pl;
    across = q.y - row * pw;
    id = vec2(col, row);
    joint = along > L || across > W;
  }

  float edge = min(min(along, len - along), min(across, W - across));
  // Voegen met anti-aliasing: het deel van de pixel dat in de voeg valt. Zo blijft een voeg van
  // 3 mm ook van ver gelijkmatig zichtbaar in plaats van te flikkeren of te verdwijnen.
  float h = 0.5 * max(length(fwidth(phys)), 1e-6);
  float covA = (max(0.0, min(along + h, len + J) - max(along - h, len)) + max(0.0, min(along + h, 0.0) - max(along - h, -J))) / (2.0 * h);
  float covB = (max(0.0, min(across + h, W + J) - max(across - h, W)) + max(0.0, min(across + h, 0.0) - max(across - h, -J))) / (2.0 * h);
  float cover = J > 0.0 ? 1.0 - (1.0 - clamp(covA, 0.0, 1.0)) * (1.0 - clamp(covB, 0.0, 1.0)) : 0.0;
  patJoint = (uPattern == 2 && joint && along <= len && across <= W) ? 1.0 : cover;
  if (uPattern == 3 && joint) patJoint = max(patJoint, 1.0);
  int ia = int(id.x);
  int ib = int(id.y);
  patShade = 1.0 + (isHash(ia, ib, uSeed + 11) - 0.5) * uVar * 0.4;
  if (uBevel > 0.0 && !joint) patShade *= mix(0.7, 1.0, smoothstep(0.0, max(uBevel, h), edge));
  int count = max(uVariantCount, uColorCount);
  patVariant = count > 1 ? min(count - 1, int(floor(isHash(ia, ib, uSeed + 23) * float(count)))) : 0;

  // Plaats in de textuur van één tegel of plank (u langs de lengte, v langs de breedte).
  vec2 uv = vec2(along / len, across / W);
  mat2 S = mat2(1.0 / len, 0.0, 0.0, 1.0 / W);
  if (uFlip == 1) {
    float fu = isHash(ia, ib, uSeed + 31);
    float fv = isHash(ia, ib, uSeed + 37);
    if (fu > 0.5) { uv.x = 1.0 - uv.x; S[0][0] = -S[0][0]; }
    if (fv > 0.5) { uv.y = 1.0 - uv.y; S[1][1] = -S[1][1]; }
  }
  mat2 Jm = S * M * R;
  patUv = uv;
  patTbnUv = Jm * phys;
  patDx = Jm * dFdx(phys);
  patDy = Jm * dFdy(phys);
}

void isPattern() {
  vec2 phys = isPhys();
  patMask = 1.0;
  patJoint = 0.0;
  patShade = 1.0;
  patVariant = 0;
  if (uMode == 1) {
    // Behang: per baan; gelijk aan wallpaperSample() in core/wallpaper.ts.
    vec2 q = uDir == 1 ? phys.yx : phys;
    float k = floor((q.x - uStripStart) / uRoll + 1e-6);
    float seam = uStripStart + k * uRoll;
    float drop = 0.0;
    if (uMatch == 1) drop = k * uDrop;
    if (uMatch == 2) drop = isHash(int(k), 3, uSeed) * uTex.y;
    vec2 uv = vec2((q.x - seam - uOffset.x) / uTex.x, (q.y - uOffset.y + drop) / uTex.y);
    mat2 Jm = mat2(1.0 / uTex.x, 0.0, 0.0, 1.0 / uTex.y);
    if (uDir == 1) Jm = Jm * mat2(0.0, 1.0, 1.0, 0.0);
    if (uKind == 2 && (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0)) patMask = 0.0;
    patUv = uv;
    patTbnUv = Jm * phys;
    patDx = Jm * dFdx(phys);
    patDy = Jm * dFdy(phys);
  } else if (uMode == 2) {
    vec2 uv = (phys - uMural.xy) / uMural.zw;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) patMask = 0.0;
    mat2 Jm = mat2(1.0 / uMural.z, 0.0, 0.0, 1.0 / uMural.w);
    patUv = uv;
    patTbnUv = Jm * phys;
    patDx = Jm * dFdx(phys);
    patDy = Jm * dFdy(phys);
  } else if (uMode == 3) {
    isLayout(phys - uOffset);
  } else {
    vec2 p = isRot(phys - uOffset, -uRot);
    mat2 Jm = mat2(1.0 / uTex.x, 0.0, 0.0, 1.0 / uTex.y) * isRotM(-uRot);
    patUv = p / uTex;
    patTbnUv = patUv;
    patDx = Jm * dFdx(phys);
    patDy = Jm * dFdy(phys);
  }
  // Gesimuleerde verfstructuren: een benadering, geen scan van het echte product.
  if (uStructure == 1) patShade *= 0.94 + 0.12 * isFbm(phys * 3.0);
  if (uStructure == 2) patShade *= 0.96 + 0.08 * isFbm(phys * 9.0);
  if (uStructure == 3) patShade *= 0.9 + 0.18 * isFbm(phys * 6.0) - step(0.985, isNoise(phys * 180.0)) * 0.12;
  if (uStructure == 4) patShade *= 0.97 + 0.03 * sin(phys.x * 2400.0) * sin(phys.y * 2400.0);
}

vec4 isSampleBase(sampler2D baseMap) {
  if (patVariant == 1 && uVariantCount > 1) return textureGrad(uVariant1, patUv, patDx, patDy);
  if (patVariant == 2 && uVariantCount > 2) return textureGrad(uVariant2, patUv, patDx, patDy);
  if (patVariant == 3 && uVariantCount > 3) return textureGrad(uVariant3, patUv, patDx, patDy);
  return textureGrad(baseMap, patUv, patDx, patDy);
}
`;

const DIFFUSE_INIT = /* glsl */ `
isPattern();
vec3 isBase = diffuse;
if (uColorCount > 0) isBase = uColors[min(patVariant, uColorCount - 1)];
vec4 diffuseColor = vec4( isBase, opacity );
`;

const MAP_FRAGMENT = /* glsl */ `
#ifdef USE_MAP
  vec4 sampledDiffuseColor = isSampleBase( map );
  diffuseColor *= mix( vec4( 1.0 ), sampledDiffuseColor, patMask );
#endif
diffuseColor.rgb *= patShade;
diffuseColor.rgb = mix( diffuseColor.rgb, uJointColor, patJoint );
`;

function patchChunk(name: keyof typeof THREE.ShaderChunk, replacer: (s: string) => string): string {
  return replacer(THREE.ShaderChunk[name] as string);
}

const grad = (src: string, sampler: string, varying: string) =>
  src.split(`texture2D( ${sampler}, ${varying} )`).join(`textureGrad( ${sampler}, patUv, patDx, patDy )`);

/** Past een standaard- of fysiek materiaal aan zodat het de fysieke patronen gebruikt. */
export function installSurfaceShader(material: THREE.MeshStandardMaterial, uniforms: SurfaceUniforms): void {
  // Voor de fysieke render (fase 8C): patronen worden met dezelfde code naar een textuur gebakken.
  material.userData.surfaceUniforms = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_MAIN}`);
    const roughness = patchChunk('roughnessmap_fragment', (s) => grad(s, 'roughnessMap', 'vRoughnessMapUv'));
    const metalness = patchChunk('metalnessmap_fragment', (s) => grad(s, 'metalnessMap', 'vMetalnessMapUv'));
    const ao = patchChunk('aomap_fragment', (s) => grad(s, 'aoMap', 'vAoMapUv'));
    const alpha = patchChunk('alphamap_fragment', (s) => grad(s, 'alphaMap', 'vAlphaMapUv'));
    const normalMaps = patchChunk('normal_fragment_maps', (s) => grad(s, 'normalMap', 'vNormalMapUv'));
    const normalBegin = patchChunk('normal_fragment_begin', (s) => s.split('vNormalMapUv').join('patTbnUv').split('vClearcoatNormalMapUv').join('patTbnUv'));
    const bump = patchChunk('bumpmap_pars_fragment', (s) =>
      s
        .split('dFdx( vBumpMapUv )').join('patDx')
        .split('dFdy( vBumpMapUv )').join('patDy')
        .split('texture2D( bumpMap, vBumpMapUv )').join('textureGrad( bumpMap, patUv, patDx, patDy )')
        .split('texture2D( bumpMap, vBumpMapUv + dSTdx )').join('textureGrad( bumpMap, patUv + dSTdx, patDx, patDy )')
        .split('texture2D( bumpMap, vBumpMapUv + dSTdy )').join('textureGrad( bumpMap, patUv + dSTdy, patDx, patDy )'),
    );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', DIFFUSE_INIT)
      .replace('#include <map_fragment>', MAP_FRAGMENT)
      .replace('#include <roughnessmap_fragment>', roughness)
      .replace('#include <metalnessmap_fragment>', metalness)
      .replace('#include <aomap_fragment>', ao)
      .replace('#include <alphamap_fragment>', alpha)
      .replace('#include <normal_fragment_begin>', normalBegin)
      .replace('#include <normal_fragment_maps>', normalMaps)
      .replace('#include <bumpmap_pars_fragment>', bump);
  };
  material.customProgramCacheKey = () => SURFACE_PROGRAM_KEY;
}
