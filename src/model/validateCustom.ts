import { CONFIGURATORS, type CabinetConfig, type CabinetModule, type Compartment, type CustomDesign, type CustomPart, type PartRole, type PartShape, type ShelfConfig } from './custom';

/** Validatie van maatwerkontwerpen. Foute waarden worden begrensd of weggelaten, nooit geraden. */

type Raw = Record<string, unknown>;
const isObj = (x: unknown): x is Raw => !!x && typeof x === 'object' && !Array.isArray(x);
const num = (x: unknown, d: number, lo = -1e6, hi = 1e6) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d);
const str = (x: unknown, d = '') => (typeof x === 'string' ? x : d);
const SHAPES: PartShape[] = ['box', 'panel', 'cylinder', 'rounded', 'extrude'];
const ROLES: PartRole[] = ['body', 'shelf', 'front', 'glass', 'back', 'top', 'base', 'handle', 'cushion', 'free'];
const vec3 = (x: unknown, d: number, lo: number, hi: number): [number, number, number] =>
  Array.isArray(x) && x.length === 3 ? (x.map((v) => num(v, d, lo, hi)) as [number, number, number]) : [d, d, d];

function part(x: unknown): CustomPart | null {
  if (!isObj(x) || !str(x.id)) return null;
  const shape = SHAPES.includes(x.shape as PartShape) ? (x.shape as PartShape) : 'box';
  const polygon = Array.isArray(x.polygon) ? x.polygon.filter((p): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === 'number' && Number.isFinite(v))).slice(0, 64) : [];
  return {
    id: str(x.id),
    name: str(x.name, 'Onderdeel'),
    shape: shape === 'extrude' && polygon.length < 3 ? 'box' : shape,
    role: ROLES.includes(x.role as PartRole) ? (x.role as PartRole) : 'free',
    size: vec3(x.size, 0.1, 0.001, 20),
    position: vec3(x.position, 0, -50, 50),
    rotationY: num(x.rotationY, 0),
    mirror: !!x.mirror,
    radius: num(x.radius, 0, 0, 1),
    polygon,
    materialId: typeof x.materialId === 'string' ? x.materialId : null,
    color: /^#[0-9a-f]{6}$/i.test(str(x.color)) ? str(x.color) : '#d9cfbf',
    grain: x.grain === 'vertical' ? 'vertical' : 'horizontal',
    groupId: typeof x.groupId === 'string' ? x.groupId : null,
  };
}

function comp(x: unknown): Compartment | null {
  if (!isObj(x) || !str(x.id)) return null;
  const types = ['open', 'shelves', 'door', 'glassDoor', 'slidingDoor', 'drawers', 'void'];
  return {
    id: str(x.id),
    height: num(x.height, 0.4, 0.02, 10),
    type: (types.includes(str(x.type)) ? x.type : 'open') as Compartment['type'],
    shelves: Math.round(num(x.shelves, 0, 0, 20)),
    drawers: Math.round(num(x.drawers, 0, 0, 12)),
    hinge: x.hinge === 'right' ? 'right' : 'left',
  };
}

function mod(x: unknown): CabinetModule | null {
  if (!isObj(x) || !str(x.id)) return null;
  const compartments = Array.isArray(x.compartments) ? x.compartments.map(comp).filter((c): c is Compartment => !!c) : [];
  return {
    id: str(x.id),
    width: num(x.width, 0.6, 0.05, 10),
    depth: typeof x.depth === 'number' && Number.isFinite(x.depth) ? num(x.depth, 0.6, 0.05, 3) : null,
    kind: x.kind === 'gap' ? 'gap' : 'cabinet',
    raise: num(x.raise, 0, 0, 5),
    bridge: !!x.bridge,
    bridgeBottom: num(x.bridgeBottom, 2.1, 0, 10),
    compartments: compartments.length ? compartments : [{ id: 'v1', height: 1, type: 'open', shelves: 0, drawers: 0, hinge: 'left' }],
  };
}

function config(x: unknown): CabinetConfig | ShelfConfig | null {
  if (!isObj(x)) return null;
  if (x.kind === 'shelves') {
    return {
      kind: 'shelves',
      width: num(x.width, 1, 0.1, 10),
      depth: num(x.depth, 0.25, 0.05, 2),
      thickness: num(x.thickness, 0.025, 0.005, 0.2),
      count: Math.round(num(x.count, 3, 1, 30)),
      spacing: num(x.spacing, 0.35, 0.05, 3),
      bottom: num(x.bottom, 1, 0, 10),
      brackets: x.brackets === 'bracket' ? 'bracket' : 'hidden',
    };
  }
  if (x.kind !== 'cabinet') return null;
  const t = isObj(x.top) ? x.top : {};
  const b = isObj(x.base) ? x.base : {};
  const u = isObj(x.upper) ? x.upper : {};
  const c = isObj(x.cushion) ? x.cushion : {};
  const modules = Array.isArray(x.modules) ? x.modules.map(mod).filter((m): m is CabinetModule => !!m) : [];
  return {
    kind: 'cabinet',
    height: num(x.height, 2, 0.1, 10),
    depth: num(x.depth, 0.6, 0.05, 3),
    board: num(x.board, 0.018, 0.003, 0.1),
    back: x.back !== false,
    backThickness: num(x.backThickness, 0.008, 0.002, 0.05),
    top: { enabled: !!t.enabled, thickness: num(t.thickness, 0.03, 0.005, 0.2), overhang: num(t.overhang, 0, 0, 0.5) },
    base: { kind: (['none', 'plinth', 'legs'].includes(str(b.kind)) ? b.kind : 'none') as CabinetConfig['base']['kind'], height: num(b.height, 0.08, 0, 1), inset: num(b.inset, 0.04, 0, 0.3) },
    handle: (['bar', 'knob', 'groove', 'none'].includes(str(x.handle)) ? x.handle : 'bar') as CabinetConfig['handle'],
    frontThickness: num(x.frontThickness, 0.019, 0.003, 0.08),
    modules: modules.length ? modules : [{ id: 'm1', width: 0.6, depth: null, kind: 'cabinet', raise: 0, bridge: false, bridgeBottom: 2.1, compartments: [{ id: 'v1', height: 1, type: 'open', shelves: 0, drawers: 0, hinge: 'left' }] }],
    upper: { enabled: !!u.enabled, bottom: num(u.bottom, 1.45, 0, 10), height: num(u.height, 0.7, 0.05, 5), depth: num(u.depth, 0.35, 0.05, 2) },
    cushion: { enabled: !!c.enabled, thickness: num(c.thickness, 0.08, 0.01, 0.4) },
  };
}

export function checkDesign(x: unknown): CustomDesign | null {
  if (!isObj(x)) return null;
  const configurator = CONFIGURATORS.some((c) => c.id === x.configurator) ? (x.configurator as CustomDesign['configurator']) : null;
  const cfg = config(x.config);
  const parts = Array.isArray(x.parts) ? x.parts.map(part).filter((p): p is CustomPart => !!p) : [];
  const mode = x.mode === 'configurator' && cfg ? 'configurator' : 'free';
  if (mode === 'free' && !parts.length) return null;
  const roleMaterials = isObj(x.roleMaterials) ? Object.fromEntries(Object.entries(x.roleMaterials).filter(([k, v]) => ROLES.includes(k as PartRole) && (v === null || typeof v === 'string'))) : {};
  const roleColors = isObj(x.roleColors) ? Object.fromEntries(Object.entries(x.roleColors).filter(([k, v]) => ROLES.includes(k as PartRole) && typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v))) : {};
  const partOverrides: CustomDesign['partOverrides'] = {};
  if (isObj(x.partOverrides)) {
    for (const [k, v] of Object.entries(x.partOverrides)) {
      if (!isObj(v)) continue;
      partOverrides[k] = {
        ...(v.materialId === null || typeof v.materialId === 'string' ? { materialId: v.materialId as string | null } : {}),
        ...(typeof v.color === 'string' && /^#[0-9a-f]{6}$/i.test(v.color) ? { color: v.color } : {}),
        ...(v.grain === 'vertical' || v.grain === 'horizontal' ? { grain: v.grain } : {}),
      };
    }
  }
  return { version: 1, mode, configurator, config: mode === 'configurator' ? cfg : null, parts: mode === 'free' ? parts : [], roleMaterials, roleColors, partOverrides };
}
