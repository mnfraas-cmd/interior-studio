import { MODEL_FORMATS, type ModelFormat } from './product';
import { emptyFinish } from './types';
import {
  PRODUCT_CATEGORIES,
  PHOTO_VIEWS,
  type MaterialSlot,
  type ModelSource,
  type Product,
  type ProductModel,
} from './product';
import { SHAPES } from './parametric';
import { checkDesign } from './validateCustom';

/** Validatie van producten (bibliotheek en projectkopieën). Onbekende of foute velden worden leeg, niet geraden. */

type Raw = Record<string, unknown>;
const isObj = (x: unknown): x is Raw => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (x: unknown) => (typeof x === 'string' ? x : '');
const posOrNull = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : null);
const vec3 = (x: unknown, fallback: number): [number, number, number] =>
  Array.isArray(x) && x.length === 3 && x.every((n) => typeof n === 'number' && Number.isFinite(n)) ? (x as [number, number, number]) : [fallback, fallback, fallback];

function checkModel(x: unknown): ProductModel | null {
  if (!isObj(x)) return null;
  if (x.kind === 'parametric') {
    const shape = SHAPES.find((s) => s.id === x.shape);
    if (!shape) return null;
    const params = isObj(x.params) ? Object.fromEntries(Object.entries(x.params).filter(([, v]) => ['number', 'string', 'boolean'].includes(typeof v))) : {};
    return { kind: 'parametric', shape: shape.id, params: params as Record<string, number | string | boolean> };
  }
  if (x.kind === 'custom') {
    const design = checkDesign(x.design);
    return design ? { kind: 'custom', design } : null;
  }
  if (x.kind === 'file' && MODEL_FORMATS.includes(String(x.format) as ModelFormat) && isObj(x.mainFile) && Array.isArray(x.files)) {
    const files = x.files.filter((f): f is Raw => isObj(f) && typeof f.assetId === 'string' && typeof f.name === 'string').map((f) => ({ assetId: f.assetId as string, name: f.name as string, mimeType: str(f.mimeType) || undefined, bytes: typeof f.bytes === 'number' ? f.bytes : undefined }));
    const main = files.find((f) => f.assetId === (x.mainFile as Raw).assetId);
    if (!main) return null;
    const t = isObj(x.transform) ? x.transform : {};
    const scale = vec3(t.scale, 1);
    return {
      kind: 'file',
      format: x.format as ModelFormat,
      mainFile: main,
      files,
      transform: { rotation: vec3(t.rotation, 0), scale: scale.every((v) => v > 0) ? scale : [1, 1, 1], alignToFloor: t.alignToFloor !== false },
      materialNames: Array.isArray(x.materialNames) ? x.materialNames.map(String) : [],
    };
  }
  return null;
}

export function checkProduct(x: unknown): Product | string {
  if (!isObj(x) || typeof x.id !== 'string' || !x.id) return 'product zonder id';
  const now = new Date().toISOString();
  const model = checkModel(x.model);
  const sources: ModelSource[] = ['original', 'manual', 'simplified', 'ai', 'none'];
  let modelSource = sources.includes(x.modelSource as ModelSource) ? (x.modelSource as ModelSource) : 'none';
  if (!model) modelSource = 'none';
  const slots: MaterialSlot[] = Array.isArray(x.slots)
    ? x.slots.filter(isObj).filter((s) => typeof s.id === 'string').map((s) => ({ id: s.id as string, name: str(s.name) || (s.id as string), color: str(s.color) || '#cccccc', finish: isObj(s.finish) ? { ...emptyFinish(), ...(s.finish as object) } : emptyFinish() }))
    : [];
  const prov = isObj(x.provenance) ? x.provenance : {};
  return {
    id: x.id,
    name: str(x.name) || 'Naamloos product',
    category: PRODUCT_CATEGORIES.some((c) => c.id === x.category) ? (x.category as Product['category']) : 'decor',
    brand: str(x.brand),
    sku: str(x.sku),
    shop: str(x.shop),
    url: str(x.url),
    price: typeof x.price === 'number' && Number.isFinite(x.price) && x.price >= 0 ? x.price : null,
    currency: str(x.currency) || 'EUR',
    width: posOrNull(x.width),
    depth: posOrNull(x.depth),
    height: posOrNull(x.height),
    color: str(x.color),
    material: str(x.material),
    notes: str(x.notes),
    photos: Array.isArray(x.photos)
      ? x.photos.filter((p): p is Raw => isObj(p) && typeof p.assetId === 'string').map((p) => ({ assetId: p.assetId as string, name: str(p.name), mimeType: str(p.mimeType) || undefined, bytes: typeof p.bytes === 'number' ? p.bytes : undefined, view: PHOTO_VIEWS.some((v) => v.id === p.view) ? (p.view as Product['photos'][number]['view']) : 'perspective' }))
      : [],
    model,
    modelSource,
    slots,
    favorite: x.favorite === true,
    provenance: { method: ['link', 'photos', 'model', 'manual'].includes(String(prov.method)) ? (prov.method as Product['provenance']['method']) : 'manual', readFields: Array.isArray(prov.readFields) ? prov.readFields.map(String) : [], readAt: typeof prov.readAt === 'string' ? prov.readAt : null },
    createdAt: str(x.createdAt) || now,
    updatedAt: str(x.updatedAt) || now,
  };
}
