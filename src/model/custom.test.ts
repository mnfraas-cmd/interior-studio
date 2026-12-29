import { aroundOpeningConfig, designConflicts, placementOnFace, partWorldFootprint } from '../core/customPlacement';
import { faceSurface } from '../core/surfaces';
import { computeWallGeometries } from '../core/walls';
import { DEFAULT_WALLPAPER_ASSUMPTIONS, wallpaperRolls } from '../core/calculators';
import { wallpaperChecks } from '../core/wallpaper';
import {
  cabinetWidth,
  carcassHeight,
  cutList,
  designBounds,
  designElevation,
  designParts,
  designSize,
  detachDesign,
  generateCabinet,
  newDesign,
  newPart,
  normalizeDesign,
  partFootprint,
  placedParts,
  presetConfig,
  type CabinetConfig,
  type CustomDesign,
} from './custom';
import { productFromDesign } from './customProduct';
import { createOpening, createWall } from './factory';
import { newMaterial } from './validateMaterial';
import { checkProduct } from './validateProduct';
import { newProduct } from '../store/libraryStore';

const F = 'floor_1';
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;

describe('kastconfigurator', () => {
  it('inbouwkast: modules, plaatdikte en hoogte tot het plafond kloppen', () => {
    const c = presetConfig('builtin', 2.6) as CabinetConfig;
    expect(cabinetWidth(c)).toBeCloseTo(2.4, 9);
    const d = newDesign('builtin', 2.6);
    const size = designSize(d);
    expect(size.width).toBeCloseTo(2.4, 6);
    expect(size.height).toBeCloseTo(2.6, 6);
    // Diepte = korpus + front + greep
    expect(size.depth).toBeCloseTo(0.6 + c.frontThickness + 0.03, 6);
    const parts = designParts(d);
    expect(parts.filter((p) => p.name.endsWith('zijwand links'))).toHaveLength(3);
    expect(parts.filter((p) => p.role === 'front')).toHaveLength(3);
    expect(parts.filter((p) => p.role === 'shelf')).toHaveLength(12); // 4 per kast
    for (const p of parts.filter((x) => x.role === 'body')) expect(Math.min(...p.size)).toBeCloseTo(c.board, 9);
  });

  it('vakken vullen precies de beschikbare hoogte, lades en deuren per vak', () => {
    const d = newDesign('kitchen');
    const c = d.config as CabinetConfig;
    const parts = designParts(d);
    expect(parts.filter((p) => p.name.includes('ladefront'))).toHaveLength(5);
    expect(parts.find((p) => p.role === 'top')!.size[1]).toBeCloseTo(0.03, 9);
    expect(parts.filter((p) => p.name.startsWith('Bovenkast') && p.role === 'front')).toHaveLength(4);
    // Bovenblad ligt op de korpushoogte
    const top = parts.find((p) => p.role === 'top')!;
    expect(top.position[1] - top.size[1] / 2).toBeCloseTo(c.base.height + carcassHeight(c), 9);
    expect(designBounds(parts).max[1]).toBeCloseTo(c.upper.bottom + c.upper.height, 9);
  });

  it('doorgang: geen onderdelen onder de kast boven de doorgang', () => {
    const d = newDesign('aroundOpening', 2.6);
    const c = d.config as CabinetConfig;
    const gapIndex = c.modules.findIndex((m) => m.kind === 'gap');
    const x0 = -cabinetWidth(c) / 2 + c.modules.slice(0, gapIndex).reduce((s, m) => s + m.width, 0);
    const x1 = x0 + c.modules[gapIndex].width;
    for (const p of designParts(d)) {
      const xs = partFootprint(p).map((q) => q[0]);
      const inGap = Math.min(...xs) > x0 - 1e-6 && Math.max(...xs) < x1 + 1e-6;
      if (inGap) expect(p.position[1] - p.size[1] / 2).toBeGreaterThanOrEqual(c.modules[gapIndex].bridgeBottom - 1e-6);
    }
  });

  it('module toevoegen, dupliceren en een afwijkende diepte', () => {
    const d = newDesign('openShelving');
    const c = d.config as CabinetConfig;
    c.modules[1].depth = 0.25;
    const parts = generateCabinet(c);
    const m1 = parts.filter((p) => p.id.startsWith(c.modules[1].id) && p.name.includes('zijwand'));
    expect(m1[0].size[2]).toBeCloseTo(0.25, 9);
    // Achterkant blijft op één lijn (tegen de muur)
    const backs = parts.filter((p) => p.name.includes('zijwand')).map((p) => p.position[2] - p.size[2] / 2);
    expect(Math.max(...backs) - Math.min(...backs)).toBeLessThan(1e-9);
  });

  it('losmaken maakt alle onderdelen vrij bewerkbaar en behoudt materialen', () => {
    const d = newDesign('dresser');
    d.roleMaterials.front = 'mat_eiken';
    const free = detachDesign(d);
    expect(free.mode).toBe('free');
    expect(free.parts.length).toBe(designParts(d).length);
    expect(free.parts.filter((p) => p.role === 'front').every((p) => p.materialId === 'mat_eiken')).toBe(true);
  });
});

describe('maatwerk rondom bestaande architectuur', () => {
  // Muur van 4 m met een deur van 83 cm in het midden.
  const wall = createWall(F, { x: 0, z: 0 }, { x: 4, z: 0 }, { thickness: 0.1, height: 2.6 });
  const door = createOpening(F, wall.id, 'door', 2, { width: 0.83, height: 2.11, sill: 0 });
  const window = createOpening(F, wall.id, 'window', 3.4, { width: 0.6, height: 1, sill: 0.9 });
  const geoms = computeWallGeometries([wall], [door, window]);
  const g = geoms.get(wall.id)!;
  const face = faceSurface(g, 'left');

  it('kast rondom een deur gebruikt de werkelijke ruimte, met een kast boven de deur', () => {
    const { config, xCenter, warnings } = aroundOpeningConfig(face, door.id, { start: 0.5, end: 3, depth: 0.4, upperDepth: 0.3, clearance: 0.02, height: 2.6, maxModule: 0.8 });
    expect(warnings).toEqual([]);
    expect(cabinetWidth(config)).toBeCloseTo(2.5, 6);
    const gap = config.modules.find((m) => m.kind === 'gap')!;
    expect(gap.width).toBeCloseTo(0.83 + 0.04, 6);
    expect(gap.bridge).toBe(true);
    expect(gap.bridgeBottom).toBeCloseTo(2.11 + 0.02, 9);
    expect(gap.depth).toBeCloseTo(0.3, 9);
    expect(config.modules.filter((m) => m.kind === 'cabinet').every((m) => m.width <= 0.8 + 1e-9)).toBe(true);
    expect(xCenter).toBeCloseTo(1.75, 9);

    const d: CustomDesign = { ...newDesign('aroundOpening'), config };
    const parts = placedParts(d);
    const size = designSize(d);
    const place = placementOnFace(face, xCenter, size.depth);
    // Achterkant tegen de wand: de kleinste afstand tot het vlak is 0.
    const dist = parts.flatMap((p) => partWorldFootprint(p, place)).map((q) => q.z - face.left.z);
    expect(Math.min(...dist)).toBeCloseTo(0, 4);
    const conflicts = designConflicts(parts, { ...place, elevation: 0 }, { faces: [face], walls: [g], furniture: [], floorHeight: 2.6 });
    expect(conflicts).toEqual([]);
  });

  it('meldt een kast die een raam blokkeert, te hoog is of een meubel raakt', () => {
    const d = newDesign('builtin', 2.7);
    const parts = placedParts(d);
    const size = designSize(d);
    const place = { ...placementOnFace(face, 2.8, size.depth), elevation: 0 };
    const sofa = { id: 'f1', type: 'furniture' as const, name: 'Bank', floorId: F, productId: 'p', position: { x: 2.8, z: 0.6 }, elevation: 0, rotation: 0, width: 2, depth: 0.9, height: 0.8, sizeLocked: true, slotOverrides: {} };
    const conflicts = designConflicts(parts, place, { faces: [face], walls: [g], furniture: [sofa], floorHeight: 2.6 });
    expect(conflicts.some((c) => c.includes('opening'))).toBe(true);
    expect(conflicts.some((c) => c.includes('270 cm hoog'))).toBe(true);
    expect(conflicts.some((c) => c.includes('Bank'))).toBe(true);
  });

  it('te weinig ruimte naast de opening: geen kast en een duidelijke melding', () => {
    const r = aroundOpeningConfig(face, door.id, { start: 1.5, end: 2.6, depth: 0.4, upperDepth: 0.4, clearance: 0.02, height: 2.6, maxModule: 0.8 });
    expect(r.warnings.some((w) => w.includes('te smal'))).toBe(true);
    expect(cabinetWidth(r.config)).toBeCloseTo(1.1, 6);
  });
});

describe('vrije meubelbouw', () => {
  it('draaien, spiegelen en vrije vormen hebben het juiste grondvlak', () => {
    const p = newPart('box', { size: [1, 0.5, 0.2], position: [0, 0.25, 0], rotationY: Math.PI / 2 });
    const fp = partFootprint(p);
    const xs = fp.map((q) => q[0]);
    const zs = fp.map((q) => q[1]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(0.2, 9);
    expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(1, 9);
    const l = newPart('extrude');
    const mirrored = { ...l, mirror: true };
    expect(partFootprint(mirrored).map((q) => q[0])).toEqual(partFootprint(l).map((q) => -q[0] + 0));
  });

  it('een vrij ontwerp wordt bij opslaan op de nul gezet; wandplanken krijgen hun hoogte', () => {
    const d = newDesign(null);
    d.parts = [newPart('box', { size: [0.5, 0.4, 0.4], position: [2, 1.2, -1] })];
    const n = normalizeDesign(d);
    expect(n.parts[0].position).toEqual([0, 0.2, 0]);
    expect(designElevation(newDesign('wallShelves'))).toBeCloseTo(1.1, 9);
    expect(designBounds(placedParts(newDesign('wallShelves'))).min[1]).toBeCloseTo(0, 9);
  });

  it('onderdelenlijst voegt gelijke onderdelen samen', () => {
    const rows = cutList(designParts(newDesign('openShelving')));
    const sides = rows.find((r) => r.name === 'Zijwand links')!;
    expect(sides.count).toBe(4);
    expect(sides.dims).toEqual([1.6, 0.38, 0.018]);
  });

  it('wordt een product met een materiaalslot per onderdeel en overleeft validatie', () => {
    const d = newDesign('seatBench');
    d.roleMaterials.cushion = 'mat_stof';
    const product = productFromDesign(d, newProduct('custom'), 'Zitbank');
    expect(product.width).toBeCloseTo(1.6, 6);
    expect(product.slots.length).toBe(designParts(d).length);
    expect(product.slots.find((s) => s.name === 'Zitkussen')!.finish.materialId).toBe('mat_stof');
    const checked = checkProduct(JSON.parse(JSON.stringify(product)));
    expect(typeof checked).not.toBe('string');
    expect((checked as typeof product).model).toEqual(product.model);
  });
});

describe('verbeterpunten fase 4: behang', () => {
  const behang = () => {
    const m = newMaterial('wallpaper', 'B');
    m.wallpaper = { kind: 'pattern', rollWidth: 0.53, rollLength: 10.05, patternRepeat: 0.64, horizontalRepeat: null, match: 'offset', offset: 0.32, direction: 'vertical' };
    m.texture = { assetId: 't', sourceAssetId: 't', width: 0.53, height: 0.64, edits: { quad: [[0, 0], [1, 0], [1, 1], [0, 1]], rotation: 0, flipX: false, flipY: false, brightness: 0, contrast: 0, saturation: 0, hue: 0 }, pixelWidth: 530, pixelHeight: 640 };
    return m;
  };

  it('geen waarschuwing als textuur en rapport kloppen', () => {
    expect(wallpaperChecks(behang())).toEqual([]);
  });

  it('waarschuwt als de textuurmaat niet past bij het rapport of de rolbreedte, of uitrekt', () => {
    const m = behang();
    m.texture!.height = 0.6;
    expect(wallpaperChecks(m).some((w) => w.includes('rapport'))).toBe(true);
    const n = behang();
    n.texture!.width = 0.5;
    n.texture!.pixelWidth = 500;
    expect(wallpaperChecks(n).some((w) => w.includes('naden'))).toBe(true);
    const s = behang();
    s.texture!.pixelHeight = 500;
    expect(wallpaperChecks(s).some((w) => w.includes('uitgerekt'))).toBe(true);
    const t = behang();
    t.texture!.height = 1.28; // twee rapporten: prima
    t.texture!.pixelHeight = 1280;
    expect(wallpaperChecks(t)).toEqual([]);
  });

  it('behangcalculator rekent met horizontale banen bij liggend behang', () => {
    const m = behang();
    m.wallpaper!.direction = 'horizontal';
    m.wallpaper!.match = 'straight';
    m.wallpaper!.offset = 0;
    const r = wallpaperRolls(m, [{ name: 'W', width: 4, height: 2.6, stripStart: 0, openings: [] }], DEFAULT_WALLPAPER_ASSUMPTIONS);
    // 2,60 m hoog / 0,53 m = 5 banen van 4,05 m (afgerond op het rapport: 4,48 m)
    expect(r.strips).toHaveLength(5);
    expect(r.strips[0].cutLength).toBeCloseTo(4.48, 9);
    expect(r.stripsPerRoll).toBe(2);
    expect(r.rolls).toBe(3);
  });
});

void near;
