import { emptyFinish } from './types';
import type { MaterialSlot, ParametricShapeId, ProductCategory } from './product';

/**
 * Parametrische basisvormen voor producten zonder 3D-model.
 *
 * De buitenmaten (breedte, diepte, hoogte) komen altijd van het product.
 * De vormparameters bepalen de opbouw daarbinnen. Het resultaat is een
 * vereenvoudigd model: het geeft maat en verhouding weer, geen exacte vorm.
 */

export type ParamValue = number | string | boolean;

export interface ParamDef {
  key: string;
  label: string;
  type: 'length' | 'count' | 'select' | 'bool';
  default: ParamValue;
  min?: number;
  max?: number;
  options?: { value: string; label: string }[];
  tip?: string;
}

export interface ShapeDef {
  id: ParametricShapeId;
  label: string;
  categories: ProductCategory[];
  /** Standaard buitenmaten in meters, voor als het product nog geen maten heeft. */
  defaults: { width: number; depth: number; height: number };
  params: ParamDef[];
  slots: { id: string; name: string; color: string }[];
}

const L = (key: string, label: string, def: number, min = 0, max = 5, tip?: string): ParamDef => ({ key, label, type: 'length', default: def, min, max, tip });
const N = (key: string, label: string, def: number, min: number, max: number): ParamDef => ({ key, label, type: 'count', default: def, min, max });
const S = (key: string, label: string, def: string, options: [string, string][]): ParamDef => ({
  key,
  label,
  type: 'select',
  default: def,
  options: options.map(([value, l]) => ({ value, label: l })),
});
const B = (key: string, label: string, def: boolean): ParamDef => ({ key, label, type: 'bool', default: def });

const SOFA_SLOTS = [
  { id: 'upholstery', name: 'Bekleding', color: '#b8ab98' },
  { id: 'frame', name: 'Frame', color: '#a39783' },
  { id: 'legs', name: 'Poten', color: '#3a3430' },
];

const SOFA_PARAMS = [
  L('seatHeight', 'Zithoogte', 0.44, 0.2, 0.8),
  L('armWidth', 'Breedte armleuning', 0.18, 0, 0.5),
  L('armHeight', 'Hoogte armleuning', 0.62, 0.3, 1.2),
  L('backDepth', 'Dikte rugleuning', 0.2, 0.05, 0.5),
  L('legHeight', 'Hoogte poten', 0.1, 0, 0.4),
];

export const SHAPES: ShapeDef[] = [
  {
    id: 'sofa',
    label: 'Rechte bank',
    categories: ['seating'],
    defaults: { width: 2.2, depth: 0.95, height: 0.82 },
    params: [...SOFA_PARAMS, N('seats', 'Aantal zitkussens', 3, 1, 6)],
    slots: SOFA_SLOTS,
  },
  {
    id: 'cornerSofa',
    label: 'Hoekbank',
    categories: ['seating'],
    defaults: { width: 2.8, depth: 1.7, height: 0.82 },
    params: [
      ...SOFA_PARAMS,
      L('seatDepth', 'Diepte zitgedeelte', 0.95, 0.5, 1.5, 'Diepte van het lange deel; het hoekdeel loopt tot de totale diepte'),
      L('chaiseWidth', 'Breedte hoekdeel', 0.95, 0.5, 2),
      S('side', 'Hoekdeel aan', 'right', [
        ['left', 'linkerkant'],
        ['right', 'rechterkant'],
      ]),
    ],
    slots: SOFA_SLOTS,
  },
  {
    id: 'modularSofa',
    label: 'Modulaire bank',
    categories: ['seating'],
    defaults: { width: 3.2, depth: 1.0, height: 0.75 },
    params: [
      ...SOFA_PARAMS,
      N('modules', 'Aantal modules', 4, 1, 8),
      S('arms', 'Armleuningen', 'both', [
        ['both', 'beide kanten'],
        ['left', 'alleen links'],
        ['right', 'alleen rechts'],
        ['none', 'geen'],
      ]),
    ],
    slots: SOFA_SLOTS,
  },
  {
    id: 'armchair',
    label: 'Fauteuil',
    categories: ['seating'],
    defaults: { width: 0.85, depth: 0.9, height: 0.95 },
    params: SOFA_PARAMS,
    slots: SOFA_SLOTS,
  },
  {
    id: 'table',
    label: 'Tafel',
    categories: ['tables', 'tv', 'kitchen'],
    defaults: { width: 1.8, depth: 0.9, height: 0.75 },
    params: [
      S('shape', 'Blad', 'rect', [
        ['rect', 'rechthoekig'],
        ['round', 'rond / ovaal'],
      ]),
      L('topThickness', 'Dikte blad', 0.03, 0.01, 0.2),
      S('base', 'Onderstel', 'legs', [
        ['legs', 'vier poten'],
        ['pedestal', 'middenpoot'],
        ['trestle', 'twee schragen'],
      ]),
      L('legThickness', 'Dikte poten', 0.06, 0.02, 0.3),
      L('legInset', 'Poten vanaf rand', 0.05, 0, 0.5),
    ],
    slots: [
      { id: 'top', name: 'Blad', color: '#b8946a' },
      { id: 'legs', name: 'Onderstel', color: '#2f2b28' },
    ],
  },
  {
    id: 'chair',
    label: 'Stoel',
    categories: ['chairs'],
    defaults: { width: 0.48, depth: 0.55, height: 0.82 },
    params: [L('seatHeight', 'Zithoogte', 0.46, 0.2, 0.9), L('seatThickness', 'Dikte zitting', 0.05, 0.01, 0.2), L('legThickness', 'Dikte poten', 0.03, 0.01, 0.1), B('arms', 'Armleuningen', false)],
    slots: [
      { id: 'seat', name: 'Zitting', color: '#b8ab98' },
      { id: 'frame', name: 'Frame en rug', color: '#8c7a66' },
      { id: 'legs', name: 'Poten', color: '#2f2b28' },
    ],
  },
  {
    id: 'cabinet',
    label: 'Kast',
    categories: ['storage', 'tv', 'kitchen', 'sanitary', 'custom'],
    defaults: { width: 1.2, depth: 0.45, height: 2.0 },
    params: [
      L('plinth', 'Plint / pootjes', 0.08, 0, 0.4),
      N('columns', 'Aantal vakken naast elkaar', 2, 1, 10),
      S('front', 'Front', 'doors', [
        ['doors', 'deuren'],
        ['drawers', 'laden'],
        ['open', 'open vakken'],
      ]),
      N('shelves', 'Planken / laden per vak', 3, 0, 12),
      B('legs', 'Op pootjes', false),
    ],
    slots: [
      { id: 'body', name: 'Corpus', color: '#e9e4da' },
      { id: 'fronts', name: 'Fronten', color: '#dcd5c8' },
      { id: 'plinth', name: 'Plint / poten', color: '#3a3430' },
    ],
  },
  {
    id: 'rug',
    label: 'Vloerkleed',
    categories: ['rugs'],
    defaults: { width: 2.0, depth: 3.0, height: 0.015 },
    params: [S('shape', 'Vorm', 'rect', [['rect', 'rechthoekig'], ['round', 'rond / ovaal']])],
    slots: [{ id: 'rug', name: 'Kleed', color: '#c9bba5' }],
  },
  {
    id: 'lamp',
    label: 'Lamp',
    categories: ['lighting'],
    defaults: { width: 0.45, depth: 0.45, height: 1.6 },
    params: [
      S('kind', 'Soort', 'floor', [
        ['floor', 'vloerlamp'],
        ['table', 'tafellamp'],
        ['pendant', 'hanglamp'],
      ]),
      S('shade', 'Kap', 'drum', [
        ['drum', 'cilinder'],
        ['cone', 'kegel'],
        ['dome', 'koepel'],
        ['globe', 'bol'],
      ]),
      L('shadeHeight', 'Hoogte kap', 0.3, 0.05, 1.5),
      L('baseDiameter', 'Diameter voet', 0.3, 0.05, 1),
    ],
    slots: [
      { id: 'shade', name: 'Kap', color: '#efe8da' },
      { id: 'frame', name: 'Voet en stang', color: '#2f2b28' },
    ],
  },
  {
    id: 'bed',
    label: 'Bed',
    categories: ['beds'],
    defaults: { width: 1.8, depth: 2.1, height: 1.0 },
    params: [L('frameHeight', 'Hoogte frame', 0.3, 0.05, 0.8), L('mattressHeight', 'Dikte matras', 0.22, 0.05, 0.5), L('headboardThickness', 'Dikte hoofdbord', 0.08, 0, 0.3), L('legHeight', 'Hoogte poten', 0.08, 0, 0.4)],
    slots: [
      { id: 'frame', name: 'Frame', color: '#a39783' },
      { id: 'mattress', name: 'Matras en dekbed', color: '#f1eee8' },
      { id: 'headboard', name: 'Hoofdbord', color: '#b8ab98' },
    ],
  },
  {
    id: 'box',
    label: 'Blok (maatwerk)',
    categories: ['custom', 'decor', 'curtains', 'kitchen', 'sanitary'],
    defaults: { width: 1, depth: 0.6, height: 0.9 },
    params: [],
    slots: [{ id: 'body', name: 'Corpus', color: '#d9d1c4' }],
  },
];

export const shapeDef = (id: ParametricShapeId): ShapeDef => SHAPES.find((s) => s.id === id) ?? SHAPES[SHAPES.length - 1];

export function defaultParams(id: ParametricShapeId): Record<string, ParamValue> {
  return Object.fromEntries(shapeDef(id).params.map((p) => [p.key, p.default]));
}

export function slotsFor(id: ParametricShapeId): MaterialSlot[] {
  return shapeDef(id).slots.map((s) => ({ ...s, finish: emptyFinish() }));
}

/** Een passende basisvorm per categorie, als voorstel. */
export function suggestedShape(category: ProductCategory): ParametricShapeId {
  const map: Partial<Record<ProductCategory, ParametricShapeId>> = {
    seating: 'sofa',
    tables: 'table',
    chairs: 'chair',
    storage: 'cabinet',
    tv: 'cabinet',
    beds: 'bed',
    lighting: 'lamp',
    rugs: 'rug',
    kitchen: 'cabinet',
  };
  return map[category] ?? 'box';
}
