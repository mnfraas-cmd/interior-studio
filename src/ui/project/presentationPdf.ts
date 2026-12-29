import { computeBudget, posten, materialUsage, placedProducts, shoppingList, groupBySupplier, treatments } from '../../core/planning';
import { drawPlan, planBounds, tint, type PlanKind, type PlanLegendItem } from '../../core/planDrawing';
import { mergePalettes, type PaletteColor } from '../../core/palette';
import { polygonArea } from '../../core/polygon';
import { allFaceSurfaces, effectiveFinishes, faceKey, type FaceSurface } from '../../core/surfaces';
import { computeWallGeometries } from '../../core/walls';
import { cutList, placedParts } from '../../model/custom';
import { materialCategoryLabel, PRICE_UNIT_LABELS, type Material } from '../../model/materials';
import { budgetCategoryLabel, orderStatusLabel } from '../../model/planning';
import { categoryLabel } from '../../model/product';
import type { AreaElement, FurnitureElement, OpeningElement, Project, WallElement } from '../../model/types';
import { variantState } from '../../model/variants';
import { drawBoard } from './boardCanvas';
import { captureVariants, type Pose } from './capture';
import { measure } from './PalettesPage';
import { ACCENT, assetToJpeg, Doc, INK, LINE, PdfPainter, safe, SOFT, type Orientation, type PageFormat } from './pdfKit';

/**
 * Interieurplan als PDF (fase 7): uit de werkelijke ontwerpgegevens van één variant.
 * Er worden geen meubels, prijzen of details verzonnen; wat ontbreekt, staat er als "onbekend".
 */

export type SectionId = 'cover' | 'concept' | 'moodboards' | 'architecture' | 'furnished' | 'overview3d' | 'renders' | 'walls' | 'materials' | 'colors' | 'lighting' | 'custom' | 'products' | 'budget' | 'shopping' | 'links';

export const SECTIONS: { id: SectionId; label: string }[] = [
  { id: 'cover', label: 'Voorblad' },
  { id: 'concept', label: 'Het interieurconcept' },
  { id: 'moodboards', label: 'Moodboards' },
  { id: 'architecture', label: 'Bouwkundige plattegrond' },
  { id: 'furnished', label: 'Inrichtingsplattegrond' },
  { id: 'overview3d', label: '3D-overzicht' },
  { id: 'renders', label: 'Renders' },
  { id: 'walls', label: 'Wandaanzichten' },
  { id: 'materials', label: 'Materiaalpalet' },
  { id: 'colors', label: 'Kleurenpalet' },
  { id: 'lighting', label: 'Verlichtingsplan' },
  { id: 'custom', label: 'Maatwerk en technische aanzichten' },
  { id: 'products', label: 'Productenoverzicht' },
  { id: 'budget', label: 'Budgetoverzicht' },
  { id: 'shopping', label: 'Boodschappenlijst' },
  { id: 'links', label: 'Productlinks' },
];

export interface PresentationOptions {
  variantId: string;
  sections: SectionId[];
  format: PageFormat;
  orientation: Orientation;
  title: string;
  subtitle: string;
  author: string;
  intro: string;
  /** Realistische weergave voor het 3D-overzicht (anders snelle ontwerpweergave). */
  realistic3d: boolean;
}

const eur = (v: number | null) => (v === null ? 'onbekend' : new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' }).format(v));
const cm = (m: number) => `${Math.round(m * 100)}`;

/** Afbeelding bijsnijden tot een verhouding (gecentreerd) en als JPEG teruggeven. */
async function coverCrop(url: string, ratio: number, max = 2200): Promise<{ url: string; w: number; h: number }> {
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = url;
  });
  const r = img.naturalWidth / img.naturalHeight;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;
  if (r > ratio) sw = sh * ratio;
  else sh = sw / ratio;
  const s = Math.min(1, max / sw);
  const c = document.createElement('canvas');
  c.width = Math.round(sw * s);
  c.height = Math.round(sh * s);
  c.getContext('2d')!.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, 0, 0, c.width, c.height);
  return { url: c.toDataURL('image/jpeg', 0.9), w: c.width, h: c.height };
}

function drawPlanBox(d: Doc, p: Project, elements: ReturnType<typeof variantState>, floorId: string, kind: PlanKind, box: { x: number; y: number; w: number; h: number }): PlanLegendItem[] {
  const b = planBounds(elements.elements, floorId);
  const scale = Math.min(box.w / (b.maxX - b.minX), box.h / (b.maxZ - b.minZ));
  const ox = box.x + (box.w - (b.maxX - b.minX) * scale) / 2;
  const oy = box.y + (box.h - (b.maxZ - b.minZ) * scale) / 2;
  const legend = drawPlan(new PdfPainter(d.pdf, scale, { x: b.minX, z: b.minZ }, { x: ox, y: oy }), { kind, floorId, elements: elements.elements, lights: elements.lights, products: p.products, materials: p.materials, floorColors: kind === 'furnished' });
  // Schaalstok van 1 m
  d.stroke(INK);
  d.pdf.setLineWidth(0.3);
  const sx = box.x;
  const sy = box.y + box.h + 4;
  d.pdf.line(sx, sy, sx + scale, sy);
  d.pdf.line(sx, sy - 1, sx, sy + 1);
  d.pdf.line(sx + scale, sy - 1, sx + scale, sy + 1);
  d.font('helvetica', 'normal', 7, SOFT);
  d.pdf.text(`1 m · schaal ca. 1:${Math.round(1000 / scale)}`, sx + scale + 2, sy + 1);
  return legend;
}

function legendBlock(d: Doc, legend: PlanLegendItem[], x: number, y: number, w: number, maxY: number) {
  let yy = y;
  for (const l of legend) {
    if (yy > maxY) {
      d.font('helvetica', 'italic', 7, SOFT);
      d.pdf.text(`+ ${legend.length - legend.indexOf(l)} meer`, x, yy + 3);
      break;
    }
    d.fill(l.color ? tint(l.color, 0.4) : INK);
    d.pdf.circle(x + 2.2, yy + 1.6, 2.2, 'F');
    d.font('helvetica', 'bold', 6.5, l.color ? INK : '#ffffff');
    d.pdf.text(String(l.number), x + 2.2, yy + 2.6, { align: 'center' });
    d.font('helvetica', 'normal', 8, INK);
    const name = d.pdf.splitTextToSize(safe(l.name), w - 8) as string[];
    d.pdf.text(name[0], x + 7, yy + 2.6);
    d.font('helvetica', 'normal', 7, SOFT);
    d.pdf.text(safe(l.detail), x + 7, yy + 6);
    yy += 9.5;
  }
}

/** Huispositie voor een 3D-overzicht: schuin van boven, het hele huis in beeld. */
function overviewPose(p: Project, variantId: string, floorId: string): Pose {
  const st = variantState(p, variantId);
  const b = planBounds(st.elements, floorId);
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  const r = Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) / 2;
  const fov = 40;
  const dist = (r * 1.25) / Math.sin((fov * Math.PI) / 360);
  const dir = { x: 0.5, y: 1.25, z: 0.75 };
  const n = Math.hypot(dir.x, dir.y, dir.z);
  const pos: [number, number, number] = [cx + (dir.x / n) * dist, (dir.y / n) * dist, cz + (dir.z / n) * dist];
  const dx = cx - pos[0];
  const dy = -pos[1];
  const dz = cz - pos[2];
  return { position: pos, yaw: (Math.atan2(dx, -dz) * 180) / Math.PI, pitch: (Math.atan2(dy, Math.hypot(dx, dz)) * 180) / Math.PI, fov };
}

function faceFurniture(f: FaceSurface, furniture: FurnitureElement[]) {
  const ux = (f.right.x - f.left.x) / f.length;
  const uz = (f.right.z - f.left.z) / f.length;
  const nx = -uz;
  const nz = ux;
  return furniture
    .map((o) => {
      const rx = o.position.x - f.left.x;
      const rz = o.position.z - f.left.z;
      const u = rx * ux + rz * uz;
      const dist = rx * nx + rz * nz;
      // Breedte zoals gezien vanaf de wand (meubel kan gedraaid staan).
      const along = Math.abs(Math.cos(o.rotation)) * o.width + Math.abs(Math.sin(o.rotation)) * o.depth;
      const depthToWall = Math.abs(Math.sin(o.rotation)) * o.width + Math.abs(Math.cos(o.rotation)) * o.depth;
      return { o, u, dist, along, depthToWall };
    })
    .filter((x) => x.dist > 0 && x.dist < x.depthToWall / 2 + 0.25 && x.u + x.along / 2 > 0 && x.u - x.along / 2 < f.length);
}

export interface PresentationResult {
  blob: Blob;
  /** Onderdelen die zijn overgeslagen omdat de variant er (nog) niets voor heeft. */
  skipped: string[];
}

export async function buildPresentation(p: Project, o: PresentationOptions, onProgress: (msg: string) => void): Promise<PresentationResult> {
  const variant = p.variants.find((v) => v.id === o.variantId)!;
  const st = variantState(p, o.variantId);
  const floors = p.floors.filter((f) => st.elements.some((e) => e.floorId === f.id));
  const d = new Doc(o.format, o.orientation, `${o.title} · ${variant.name}`);
  const W = d.W;
  const H = d.H;
  const m = d.m;
  const landscape = W > H;
  const renders = p.renders.filter((r) => r.variantId === o.variantId);
  const boards = p.moodboards.filter((b) => !b.variantId || b.variantId === o.variantId);
  const date = new Date().toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' });
  const skipped: string[] = [];
  const customIds = new Set(st.elements.filter((e): e is FurnitureElement => e.type === 'furniture').map((f) => p.products.find((x) => x.id === f.productId)).filter((x) => x?.model?.kind === 'custom').map((x) => x!.id));
  const isEmpty: Partial<Record<SectionId, boolean>> = {
    moodboards: !boards.length,
    renders: !renders.length,
    custom: !customIds.size,
    lighting: !st.lights.length,
    links: !shoppingList(p, o.variantId).some((i) => i.url),
  };

  for (const s of o.sections) {
    onProgress(SECTIONS.find((x) => x.id === s)!.label);
    if (isEmpty[s]) {
      skipped.push(SECTIONS.find((x) => x.id === s)!.label);
      continue;
    }
    if (s === 'cover') {
      d.page(undefined, undefined, '#f4f1ec');
      let hero: string | null = null;
      if (renders.length) hero = (await assetToJpeg(renders[renders.length - 1].assetId, 2400))?.url ?? null;
      else if (boards.length) hero = (await drawBoard(boards[0], 1.4)).toDataURL('image/jpeg', 0.9);
      const imgH = landscape ? H : H * 0.62;
      const imgW = landscape ? W * 0.58 : W;
      if (hero) {
        const c = await coverCrop(hero, imgW / imgH);
        d.pdf.addImage(c.url, 'JPEG', landscape ? W - imgW : 0, 0, imgW, imgH, undefined, 'FAST');
      } else {
        d.fill('#e7e1d7');
        d.pdf.rect(landscape ? W - imgW : 0, 0, imgW, imgH, 'F');
      }
      const tx = m;
      const ty = landscape ? H * 0.34 : imgH + 18;
      const tw = landscape ? W - imgW - 2 * m : W - 2 * m;
      d.font('helvetica', 'normal', 8, ACCENT);
      d.pdf.text('INTERIEURPLAN', tx, ty, { charSpace: 1 });
      d.font('times', 'normal', landscape ? 34 * d.scale : 36 * d.scale, INK);
      const titleLines = d.pdf.splitTextToSize(safe(o.title), tw) as string[];
      titleLines.forEach((l, i) => d.pdf.text(l, tx, ty + 14 * d.scale + i * 13 * d.scale));
      let yy = ty + 14 * d.scale + titleLines.length * 13 * d.scale;
      d.font('times', 'italic', 15 * d.scale, SOFT);
      d.pdf.text(safe(o.subtitle || variant.name), tx, yy);
      yy += 12;
      d.stroke(LINE);
      d.pdf.setLineWidth(0.25);
      d.pdf.line(tx, yy, tx + Math.min(tw, 90), yy);
      d.font('helvetica', 'normal', 8.5, INK);
      d.pdf.text(safe(`Ontwerpvariant: ${variant.name}${variant.final ? ' (definitief ontwerp)' : ''}`), tx, yy + 7);
      d.pdf.text(safe(o.author ? `Ontwerp: ${o.author} · ${date}` : date), tx, yy + 12.5);
      continue;
    }
    if (s === 'concept') {
      d.page('Concept', variant.name);
      const colW = landscape ? (W - 2 * m) * 0.55 : W - 2 * m;
      const text = [o.intro, variant.notes].filter((x) => x.trim()).join('\n\n');
      if (text) d.y += d.paragraph(text, m, colW, 11 * d.scale, INK, 'times', 'normal', 1.5) + 6;
      else {
        d.y += d.paragraph('Nog geen beschrijving van het concept. Vul bij de presentatie een inleiding in of schrijf een notitie bij de ontwerpvariant.', m, colW, 9.5, SOFT, 'helvetica', 'italic') + 6;
      }
      const areas = st.elements.filter((e): e is AreaElement => e.type === 'area');
      const prod = placedProducts(p, o.variantId);
      const budget = computeBudget(p, o.variantId);
      const facts: [string, string][] = [
        ['Ruimtes', areas.map((a) => `${a.name} (${polygonArea(a.points).toFixed(1).replace('.', ',')} m²)`).join(', ') || 'geen'],
        ['Totaal vloeroppervlak', `${areas.reduce((t, a) => t + polygonArea(a.points), 0).toFixed(1).replace('.', ',')} m²`],
        ['Producten in het ontwerp', `${prod.reduce((t, l) => t + l.placed, 0)} stuks, ${prod.length} verschillende`],
        ['Materialen', `${materialUsage(p, o.variantId).length}`],
        ['Verwachte kosten', `${eur(budget.expectedWithContingency)}${budget.missingPrice.length ? ` (exclusief ${posten(budget.missingPrice.length)} zonder prijs)` : ''}`],
      ];
      const fx = landscape ? m + colW + 12 : m;
      let fy = landscape ? m + 30 * d.scale : d.y;
      for (const [k, v] of facts) {
        d.font('helvetica', 'normal', 7, ACCENT);
        d.pdf.text(k.toUpperCase(), fx, fy, { charSpace: 0.4 });
        d.font('helvetica', 'normal', 9.5, INK);
        const lines = d.pdf.splitTextToSize(safe(v), landscape ? W - fx - m : W - 2 * m) as string[];
        lines.forEach((l, i) => d.pdf.text(l, fx, fy + 5 + i * 4.6));
        fy += 9 + lines.length * 4.6;
      }
      // Kleuren uit het ontwerp
      const pal = await designPalette(p, o.variantId);
      if (pal.length) {
        const sy = Math.max(fy, d.y) + 4;
        const sw = Math.min(24, (W - 2 * m) / pal.length - 3);
        pal.forEach((c, i) => {
          d.fill(c.hex);
          d.pdf.rect(m + i * (sw + 3), sy, sw, sw, 'F');
          d.font('helvetica', 'normal', 6.5, SOFT);
          d.pdf.text(c.hex.toUpperCase(), m + i * (sw + 3), sy + sw + 4);
        });
      }
      continue;
    }
    if (s === 'moodboards') {
      for (const b of boards) {
        d.page('Moodboard', b.name);
        const c = await drawBoard(b, 1.6);
        d.image(c.toDataURL('image/jpeg', 0.9), m, d.y, W - 2 * m, H - d.y - m - 6, c.width, c.height);
      }
      if (!boards.length) {
        d.page('Moodboards', 'Moodboards');
        d.paragraph('Voor deze variant zijn nog geen moodboards gemaakt.', m, W - 2 * m, 9.5, SOFT, 'helvetica', 'italic');
      }
      continue;
    }
    if (s === 'architecture' || s === 'furnished' || s === 'lighting') {
      for (const f of floors) {
        const title = s === 'architecture' ? 'Bouwkundige plattegrond' : s === 'furnished' ? 'Inrichtingsplattegrond' : 'Verlichtingsplan';
        d.page(floors.length > 1 ? f.name : 'Plattegrond', title);
        const legendW = s === 'architecture' ? 0 : landscape ? 62 : 0;
        const legendH = s !== 'architecture' && !landscape ? 70 : 0;
        const box = { x: m, y: d.y, w: W - 2 * m - legendW - (legendW ? 8 : 0), h: H - d.y - m - 12 - legendH };
        const legend = drawPlanBox(d, p, st, f.id, s === 'architecture' ? 'architecture' : s, box);
        if (legend.length) {
          if (landscape) legendBlock(d, legend, W - m - legendW, d.y, legendW, H - m - 12);
          else {
            const cols = 2;
            const colW = (W - 2 * m) / cols;
            const per = Math.ceil(legend.length / cols);
            for (let c = 0; c < cols; c += 1) legendBlock(d, legend.slice(c * per, (c + 1) * per), m + c * colW, H - m - legendH + 4, colW - 4, H - m - 8);
          }
        } else if (s === 'lighting') {
          d.font('helvetica', 'italic', 8.5, SOFT);
          d.pdf.text('Geen lampen in deze variant.', W - m - legendW, d.y + 4);
        }
      }
      continue;
    }
    if (s === 'overview3d') {
      d.page('Overzicht', '3D-overzicht');
      const pose = overviewPose(p, o.variantId, floors[0]?.id ?? p.floors[0].id);
      const bw = W - 2 * m;
      const bh = H - d.y - m - 8;
      const [shot] = await captureVariants([{ variantId: o.variantId, quality: o.realistic3d ? 'realistic' : 'design', width: 1800, height: Math.round((1800 * bh) / bw), pose, walls: 'low' }]);
      if (shot) d.image(shot, m, d.y, bw, bh, 1800, Math.round((1800 * bh) / bw));
      continue;
    }
    if (s === 'renders') {
      if (!renders.length) {
        d.page('Visualisaties', 'Renders');
        d.paragraph('Er zijn nog geen renders van deze variant opgeslagen (Visualiseren → Renderen → Opslaan in project).', m, W - 2 * m, 9.5, SOFT, 'helvetica', 'italic');
      }
      for (const r of renders) {
        d.page('Visualisatie', r.name.split(' · ')[0]);
        const img = await assetToJpeg(r.assetId, 2600);
        if (img) d.image(img.url, m, d.y, W - 2 * m, H - d.y - m - 8, img.w, img.h);
        d.font('helvetica', 'normal', 7, SOFT);
        d.pdf.text(safe(`${r.width} × ${r.height} px · gerenderd ${new Date(r.createdAt).toLocaleDateString('nl-NL')} · rasterweergave, een realistische indruk`), m, H - m - 2);
      }
      continue;
    }
    if (s === 'walls') {
      d.page('Wanden', 'Wandaanzichten');
      let any = false;
      for (const f of floors) {
        const onFloor = st.elements.filter((e) => e.floorId === f.id);
        const walls = onFloor.filter((e): e is WallElement => e.type === 'wall');
        const openings = onFloor.filter((e): e is OpeningElement => e.type === 'opening');
        const faces = allFaceSurfaces(computeWallGeometries(walls, openings).values());
        const finishes = effectiveFinishes(faces);
        const furniture = onFloor.filter((e): e is FurnitureElement => e.type === 'furniture');
        const chosen = faces.filter((fc) => fc.length > 0.6 && (finishes.get(faceKey(fc.wallId, fc.side))?.materialId || faceFurniture(fc, furniture).length));
        const perRow = landscape ? 2 : 1;
        const cellW = (W - 2 * m - (perRow - 1) * 10) / perRow;
        for (let i = 0; i < chosen.length; i += 1) {
          const fc = chosen[i];
          const scale = Math.min((cellW - 4) / fc.length, 70 / fc.height);
          const h = fc.height * scale + 22;
          if (i % perRow === 0) d.ensure(h, 'Wanden', 'Wandaanzichten');
          const x0 = m + (i % perRow) * (cellW + 10);
          const y0 = d.y;
          const mat = p.materials.find((mm) => mm.id === finishes.get(faceKey(fc.wallId, fc.side))?.materialId);
          // Wand
          d.fill(mat ? tint(mat.color, 0.35) : '#ffffff');
          d.stroke(INK);
          d.pdf.setLineWidth(0.35);
          const base = y0 + 8 + fc.height * scale;
          d.pdf.rect(x0, y0 + 8, fc.length * scale, fc.height * scale, 'FD');
          for (const op of fc.openings) {
            d.fill('#ffffff');
            d.pdf.rect(x0 + op.x0 * scale, base - op.top * scale, (op.x1 - op.x0) * scale, (op.top - op.bottom) * scale, 'FD');
          }
          for (const ff of faceFurniture(fc, furniture)) {
            d.fill('#f2eee8');
            d.stroke(SOFT);
            d.pdf.setLineWidth(0.2);
            const fx0 = Math.max(0, ff.u - ff.along / 2);
            const fx1 = Math.min(fc.length, ff.u + ff.along / 2);
            d.pdf.rect(x0 + fx0 * scale, base - (ff.o.elevation + ff.o.height) * scale, (fx1 - fx0) * scale, ff.o.height * scale, 'FD');
            d.font('helvetica', 'normal', 5.5, SOFT);
            d.pdf.text(safe(p.products.find((x) => x.id === ff.o.productId)?.name ?? ff.o.name).slice(0, 26), x0 + ((fx0 + fx1) / 2) * scale, base - (ff.o.elevation + ff.o.height / 2) * scale, { align: 'center' });
          }
          d.font('helvetica', 'bold', 8, INK);
          d.pdf.text(safe(fc.name), x0, y0 + 4);
          d.font('helvetica', 'normal', 7, SOFT);
          d.pdf.text(safe(`${cm(fc.length)} × ${cm(fc.height)} cm${mat ? ` · ${mat.name}` : ''}`), x0, base + 5);
          if (i % perRow === perRow - 1 || i === chosen.length - 1) d.y = base + 12;
          any = true;
        }
      }
      if (!any) d.paragraph('Geen wanden met afwerking of meubels ertegen.', m, W - 2 * m, 9.5, SOFT, 'helvetica', 'italic');
      continue;
    }
    if (s === 'materials') {
      d.page('Materialen', 'Materiaalpalet');
      const lines = materialUsage(p, o.variantId);
      if (!lines.length) d.paragraph('Geen materialen toegepast in deze variant.', m, W - 2 * m, 9.5, SOFT, 'helvetica', 'italic');
      const cols = landscape ? 3 : 2;
      const cw = (W - 2 * m - (cols - 1) * 8) / cols;
      const ch = 46;
      for (let i = 0; i < lines.length; i += 1) {
        if (i % cols === 0) d.ensure(ch, 'Materialen', 'Materiaalpalet');
        const l = lines[i];
        const x = m + (i % cols) * (cw + 8);
        const y = d.y;
        const tex = l.material.texture?.assetId ?? l.material.layout?.variants[0]?.assetId ?? null;
        const img = tex ? await assetToJpeg(tex, 500) : null;
        if (img) {
          const c = await coverCrop(img.url, 1, 500);
          d.pdf.addImage(c.url, 'JPEG', x, y, 30, 30, undefined, 'FAST');
        } else {
          d.fill(l.material.color);
          d.pdf.rect(x, y, 30, 30, 'F');
        }
        materialCaption(d, l.material, [...new Set(l.usages.map((u) => `${u.room.name}: ${u.what}`))].join(', '), x + 34, y, cw - 34);
        if (i % cols === cols - 1 || i === lines.length - 1) d.y = y + ch;
      }
      const tl = treatments(p, o.variantId);
      if (tl.length) {
        d.ensure(20, 'Materialen', 'Materiaalpalet');
        d.font('times', 'normal', 13);
        d.pdf.text('Raambekleding', m, d.y + 4);
        d.y += 8;
        d.table([{ title: 'Soort', width: 40 }, { title: 'Maat (b × h)', width: 30 }, { title: 'Stof', width: 50 }, { title: 'Aantal', width: 18, align: 'right' }, { title: 'Prijs', width: W - 2 * m - 138, align: 'right' }], tl.map((t) => [t.treatment.name, `${cm(t.width)} × ${cm(t.height)} cm`, t.material?.name ?? `kleur ${t.treatment.color}`, String(t.quantity), `${eur(t.total)}${t.priceStatus === 'schatting' && t.total !== null ? ' (schatting)' : ''}`]), { label: 'Materialen', title: 'Materiaalpalet' });
      }
      continue;
    }
    if (s === 'colors') {
      d.page('Kleuren', 'Kleurenpalet');
      const pal = await designPalette(p, o.variantId, 10);
      if (!pal.length) d.paragraph('Nog geen kleuren in deze variant.', m, W - 2 * m, 9.5, SOFT, 'helvetica', 'italic');
      const total = pal.reduce((t, c) => t + c.weight, 0) || 1;
      let x = m;
      const bandH = landscape ? 70 : 90;
      for (const c of pal) {
        const w = Math.max(14, ((W - 2 * m) * c.weight) / total);
        d.fill(c.hex);
        d.pdf.rect(x, d.y, Math.min(w, W - m - x), bandH, 'F');
        x += w;
        if (x >= W - m) break;
      }
      d.y += bandH + 8;
      d.table(
        [{ title: '', width: 10 }, { title: 'HEX', width: 30 }, { title: 'RGB', width: 40 }, { title: 'Aandeel', width: 24, align: 'right' }, { title: 'Bron', width: W - 2 * m - 104 }],
        pal.map((c) => [{ text: '■', color: c.hex }, c.hex.toUpperCase(), c.rgb.join(', '), `${Math.round((c.weight / total) * 100)}%`, 'gemeten uit texturen en productfoto’s']),
        { label: 'Kleuren', title: 'Kleurenpalet' },
      );
      const paints = materialUsage(p, o.variantId).filter((l) => l.material.category === 'paint');
      if (paints.length) {
        d.ensure(20);
        d.font('times', 'normal', 13);
        d.pdf.text('Verf', m, d.y + 4);
        d.y += 8;
        d.table([{ title: '', width: 10 }, { title: 'Verf', width: 60 }, { title: 'Kleur', width: 30 }, { title: 'Codes', width: W - 2 * m - 100 }], paints.map((l) => [{ text: '■', color: l.material.color }, l.material.name, l.material.color.toUpperCase(), (l.material.paint?.colorRefs ?? []).map((r) => `${r.system} ${r.code}`).join(', ') || 'geen RAL/NCS-code bekend']), { label: 'Kleuren', title: 'Kleurenpalet' });
      }
      continue;
    }
    if (s === 'custom') {
      const customs = st.elements.filter((e): e is FurnitureElement => e.type === 'furniture').map((f) => ({ f, prod: p.products.find((x) => x.id === f.productId) })).filter((x) => x.prod?.model?.kind === 'custom');
      const seen = new Set<string>();
      if (!customs.length) {
        d.page('Maatwerk', 'Maatwerkmeubels');
        d.paragraph('Geen maatwerkmeubels in deze variant.', m, W - 2 * m, 9.5, SOFT, 'helvetica', 'italic');
      }
      for (const { prod } of customs) {
        if (!prod || seen.has(prod.id) || prod.model?.kind !== 'custom') continue;
        seen.add(prod.id);
        d.page('Maatwerk', prod.name);
        const parts = placedParts(prod.model.design);
        d.font('helvetica', 'normal', 9, SOFT);
        d.pdf.text(safe(`Buitenmaten ${cm(prod.width ?? 0)} × ${cm(prod.depth ?? 0)} × ${cm(prod.height ?? 0)} cm (b × d × h) · ${parts.length} onderdelen`), m, d.y);
        d.y += 6;
        const views: { label: string; a: 0 | 2; b: 1 | 2 }[] = [
          { label: 'Vooraanzicht', a: 0, b: 1 },
          { label: 'Zijaanzicht', a: 2, b: 1 },
          { label: 'Bovenaanzicht', a: 0, b: 2 },
        ];
        const vw = (W - 2 * m - 16) / 3;
        const vh = landscape ? (H - d.y - m) * 0.5 : 70;
        const extent = (axis: 0 | 1 | 2) => {
          const lo = Math.min(...parts.map((q) => q.position[axis] - sizeOn(q, axis) / 2));
          const hi = Math.max(...parts.map((q) => q.position[axis] + sizeOn(q, axis) / 2));
          return { lo, hi };
        };
        views.forEach((v, i) => {
          const ea = extent(v.a);
          const eb = extent(v.b);
          const sc = Math.min((vw - 6) / (ea.hi - ea.lo || 1), (vh - 12) / (eb.hi - eb.lo || 1));
          const x0 = m + i * (vw + 8);
          const y0 = d.y + 6;
          d.font('helvetica', 'bold', 7.5, INK);
          d.pdf.text(v.label, x0, d.y + 2);
          for (const q of parts) {
            const a0 = q.position[v.a] - sizeOn(q, v.a) / 2 - ea.lo;
            const b0 = v.b === 1 ? eb.hi - (q.position[1] + sizeOn(q, 1) / 2) : q.position[v.b] - sizeOn(q, v.b) / 2 - eb.lo;
            const mat = p.materials.find((mm) => mm.id === q.materialId);
            d.fill(mat ? tint(mat.color, 0.45) : tint(q.color || '#d8d2c6', 0.4));
            d.stroke(INK);
            d.pdf.setLineWidth(0.15);
            d.pdf.rect(x0 + a0 * sc, y0 + b0 * sc, Math.max(0.2, sizeOn(q, v.a) * sc), Math.max(0.2, sizeOn(q, v.b) * sc), 'FD');
          }
          d.font('helvetica', 'normal', 6.5, SOFT);
          d.pdf.text(`${cm(ea.hi - ea.lo)} cm`, x0 + ((ea.hi - ea.lo) * sc) / 2, y0 + (eb.hi - eb.lo) * sc + 4, { align: 'center' });
        });
        d.y += vh + 10;
        const rows = cutList(parts).slice(0, 40);
        d.table([{ title: 'Onderdeel', width: 50 }, { title: 'Maten (mm)', width: 46 }, { title: 'Aantal', width: 16, align: 'right' }, { title: 'Materiaal', width: W - 2 * m - 112 }], rows.map((r) => [r.name, r.dims.map((x) => Math.round(x * 1000)).join(' × '), String(r.count), p.materials.find((mm) => mm.id === r.materialId)?.name ?? 'kleur']), { label: 'Maatwerk', title: prod.name, size: 7.5 });
        d.font('helvetica', 'italic', 7, SOFT);
        d.pdf.text('Onderdelenlijst als ontwerpindicatie; geen gecontroleerde productietekening.', m, d.y);
      }
      continue;
    }
    if (s === 'products') {
      d.page('Producten', 'Productenoverzicht');
      const lines = placedProducts(p, o.variantId);
      if (!lines.length) {
        d.paragraph('Geen producten in deze variant.', m, W - 2 * m, 9.5, SOFT, 'helvetica', 'italic');
        continue;
      }
      const rowH = 22;
      for (const l of lines) {
        d.ensure(rowH, 'Producten', 'Productenoverzicht');
        const y = d.y;
        const img = await assetToJpeg(l.photoAssetId, 400);
        if (img) d.image(img.url, m, y, 20, 18, img.w, img.h);
        else {
          d.fill('#ece7df');
          d.pdf.rect(m, y, 20, 18, 'F');
        }
        const tx = m + 24;
        d.font('helvetica', 'bold', 9, INK);
        d.pdf.text(safe(l.name), tx, y + 4);
        d.font('helvetica', 'normal', 7.5, SOFT);
        d.pdf.text(safe([l.brand, l.sku && `art. ${l.sku}`, l.category && categoryLabel(l.category), `${cm(l.dims.width)} × ${cm(l.dims.depth)} × ${cm(l.dims.height)} cm`].filter(Boolean).join(' · ')), tx, y + 8.5);
        d.pdf.text(safe([l.execution, l.rooms.map((r) => r.name).join(', ')].filter(Boolean).join(' · ')), tx, y + 12.5);
        if (l.url) {
          d.font('helvetica', 'normal', 7.5, ACCENT);
          d.pdf.textWithLink(safe(l.shop || 'webshop'), tx, y + 16.5, { url: l.url });
        }
        d.font('helvetica', 'normal', 8.5, INK);
        d.pdf.text(`${l.quantity} ×`, W - m - 48, y + 4);
        d.pdf.text(safe(eur(l.unitPrice)), W - m - 26, y + 4, { align: 'right' });
        d.font('helvetica', 'bold', 9, INK);
        d.pdf.text(safe(eur(l.total)), W - m, y + 4, { align: 'right' });
        d.font('helvetica', 'normal', 7, SOFT);
        d.pdf.text(safe(orderStatusLabel(l.order.status)), W - m, y + 8.5, { align: 'right' });
        d.stroke(LINE);
        d.pdf.setLineWidth(0.15);
        d.pdf.line(m, y + rowH - 2, W - m, y + rowH - 2);
        d.y += rowH;
      }
      const total = lines.reduce((t, l) => t + (l.total ?? 0), 0);
      const missing = lines.filter((l) => l.total === null).length;
      d.ensure(10);
      d.font('helvetica', 'bold', 10, INK);
      d.pdf.text(safe(`Totaal ${eur(total)}`), W - m, d.y + 5, { align: 'right' });
      if (missing) {
        d.font('helvetica', 'normal', 7.5, SOFT);
        d.pdf.text(`${missing} product(en) zonder prijs zijn niet meegeteld.`, W - m, d.y + 10, { align: 'right' });
      }
      continue;
    }
    if (s === 'budget') {
      d.page('Budget', 'Budgetoverzicht');
      const b = computeBudget(p, o.variantId);
      const kpis: [string, string][] = [
        ['Totaalbudget', eur(b.budget)],
        ['Verwachte kosten', eur(b.expectedWithContingency)],
        ['Resterend', eur(b.remaining)],
        ['Al uitgegeven', eur(b.spent)],
      ];
      const kw = (W - 2 * m) / kpis.length;
      kpis.forEach(([k, v], i) => {
        d.font('helvetica', 'normal', 7, ACCENT);
        d.pdf.text(k.toUpperCase(), m + i * kw, d.y + 3, { charSpace: 0.4 });
        d.font('times', 'normal', 17 * d.scale, b.remaining !== null && b.remaining < 0 && k === 'Resterend' ? '#a04432' : INK);
        d.pdf.text(safe(v), m + i * kw, d.y + 12);
      });
      d.y += 22;
      d.font('helvetica', 'normal', 8, SOFT);
      d.pdf.text(safe(`Inclusief ${p.budget.contingencyPct}% onvoorzien (${eur(b.contingency)}). Definitief ${eur(b.definitive)} · schattingen ${eur(b.estimate)}${b.missingPrice.length ? ` · ${posten(b.missingPrice.length)} zonder prijs niet meegeteld` : ''}.`), m, d.y);
      d.y += 8;
      // Staven per categorie (één reeks, één kleur)
      const max = Math.max(1, ...b.byCategory.map((c) => c.amount));
      const labelW = 38;
      const barW = W - 2 * m - labelW - 34;
      for (const c of b.byCategory) {
        d.ensure(7);
        d.font('helvetica', 'normal', 8, INK);
        d.pdf.text(safe(budgetCategoryLabel(c.category)), m, d.y + 3.5);
        d.fill(ACCENT);
        d.pdf.roundedRect(m + labelW, d.y, Math.max(0.6, (barW * Math.max(0, c.amount)) / max), 4.2, 1, 1, 'F');
        d.pdf.text(safe(eur(c.amount)), W - m, d.y + 3.5, { align: 'right' });
        d.y += 7;
      }
      d.y += 4;
      d.table(
        [{ title: 'Post', width: (W - 2 * m) * 0.46 }, { title: 'Categorie', width: (W - 2 * m) * 0.18 }, { title: 'Status', width: (W - 2 * m) * 0.16 }, { title: 'Bedrag', width: (W - 2 * m) * 0.2, align: 'right' }],
        b.lines.map((l) => [l.description, budgetCategoryLabel(l.category), orderStatusLabel(l.status), l.amount === null ? 'geen prijs' : `${eur(l.amount)}${l.priceStatus === 'schatting' ? ' *' : ''}`]),
        { label: 'Budget', title: 'Budgetoverzicht', size: 7.8, zebra: true },
      );
      d.font('helvetica', 'italic', 7, SOFT);
      d.pdf.text('* schatting (bijvoorbeeld materiaal berekend met de calculator, of een geschatte prijs).', m, d.y);
      continue;
    }
    if (s === 'shopping') {
      d.page('Bestellen', 'Boodschappenlijst');
      for (const g of groupBySupplier(shoppingList(p, o.variantId))) {
        d.ensure(18, 'Bestellen', 'Boodschappenlijst');
        d.font('times', 'normal', 12.5);
        d.pdf.text(safe(g.supplier), m, d.y + 4);
        d.y += 8;
        const cw = W - 2 * m;
        d.table(
          [{ title: '', width: 7 }, { title: 'Product', width: cw * 0.44 }, { title: 'Ruimte', width: cw * 0.17 }, { title: 'Aantal', width: cw * 0.13, align: 'right' }, { title: 'Totaal', width: cw * 0.13, align: 'right' }, { title: 'Status', width: cw * 0.13 - 7 }],
          g.items.map((i) => [i.order.checked ? '[x]' : '[ ]', { text: `${i.name}${i.detail ? ` — ${i.detail}` : ''}`, link: i.url || undefined }, i.rooms.join(', '), i.quantity === null ? '?' : `${String(i.quantity).replace('.', ',')} ${i.unit}`, eur(i.total), orderStatusLabel(i.order.status)]),
          { label: 'Bestellen', title: 'Boodschappenlijst', size: 7.8 },
        );
      }
      continue;
    }
    if (s === 'links') {
      d.page('Bronnen', 'Productlinks');
      const items = shoppingList(p, o.variantId).filter((i) => i.url);
      if (!items.length) d.paragraph('Geen productlinks bekend.', m, W - 2 * m, 9.5, SOFT, 'helvetica', 'italic');
      d.table([{ title: 'Product', width: (W - 2 * m) * 0.38 }, { title: 'Link', width: (W - 2 * m) * 0.62 }], items.map((i) => [i.name, { text: i.url, link: i.url }]), { label: 'Bronnen', title: 'Productlinks', size: 8 });
    }
  }
  return { blob: d.finish(), skipped };
}

function sizeOn(q: { size: [number, number, number]; rotationY: number }, axis: 0 | 1 | 2): number {
  if (axis === 1) return q.size[1];
  const c = Math.abs(Math.cos(q.rotationY));
  const s = Math.abs(Math.sin(q.rotationY));
  return axis === 0 ? q.size[0] * c + q.size[2] * s : q.size[0] * s + q.size[2] * c;
}

function materialCaption(d: Doc, mtl: Material, usage: string, x: number, y: number, w: number) {
  d.font('helvetica', 'bold', 8.5, INK);
  d.pdf.text((d.pdf.splitTextToSize(safe(mtl.name), w) as string[])[0], x, y + 3.5);
  d.font('helvetica', 'normal', 7, SOFT);
  const facts = [
    [materialCategoryLabel(mtl.category), mtl.brand, mtl.sku && `art. ${mtl.sku}`].filter(Boolean).join(' · '),
    mtl.layout?.width ? `${Math.round(mtl.layout.length * 1000)} × ${Math.round(mtl.layout.width * 1000)} mm` : mtl.wallpaper?.rollWidth ? `rol ${Math.round(mtl.wallpaper.rollWidth * 100)} cm${mtl.wallpaper.patternRepeat ? `, rapport ${Math.round(mtl.wallpaper.patternRepeat * 100)} cm` : ''}` : '',
    !mtl.texture ? `kleur ${mtl.color.toUpperCase()}` : '',
    (mtl.paint?.colorRefs ?? []).map((r) => `${r.system} ${r.code}`).join(', '),
    mtl.price !== null ? `${eur(mtl.price)} ${PRICE_UNIT_LABELS[mtl.priceUnit]}` : 'prijs onbekend',
    mtl.shop,
  ].filter(Boolean);
  let yy = y + 7.5;
  for (const f of facts) {
    const l = (d.pdf.splitTextToSize(safe(f), w) as string[])[0];
    d.pdf.text(l, x, yy);
    yy += 3.6;
  }
  d.font('helvetica', 'italic', 6.5, SOFT);
  (d.pdf.splitTextToSize(safe(usage), w) as string[]).slice(0, 2).forEach((l, i) => d.pdf.text(l, x, yy + 0.5 + i * 3.2));
  if (mtl.url) d.pdf.link(x, y, w, 30, { url: mtl.url });
}

/** Palet van een variant: gemeten uit texturen, verfkleuren en productfoto's. */
export async function designPalette(p: Project, variantId: string, max = 7): Promise<PaletteColor[]> {
  const cols: PaletteColor[] = [];
  for (const l of materialUsage(p, variantId)) {
    const tex = l.material.texture?.assetId ?? l.material.layout?.variants[0]?.assetId;
    if (tex) cols.push(...(await measure(tex, false)));
    else {
      const h = l.material.color;
      cols.push({ hex: h, rgb: [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)], weight: 1 });
    }
  }
  for (const pr of placedProducts(p, variantId)) if (pr.photoAssetId) cols.push(...(await measure(pr.photoAssetId, true)).map((c) => ({ ...c, weight: c.weight * 0.6 })));
  return mergePalettes(cols, max);
}
