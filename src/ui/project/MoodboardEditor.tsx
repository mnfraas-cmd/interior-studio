import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal, AlignStartVertical,
  ArrowDownToLine, ArrowUpToLine, ChevronDown, ChevronUp, Copy, Crop, Download, Eraser, Group, ImagePlus, Lock, LockOpen,
  Redo2, Search, Sparkles, StickyNote, Trash2, Type, Undo2, Ungroup, X, ZoomIn, ZoomOut,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import { LAYOUT_STYLES, suggestLayout, type LayoutStyle } from '../../core/boardLayout';
import { removeBackground } from '../../core/cutout';
import { createId } from '../../core/ids';
import { mergePalettes } from '../../core/palette';
import { BOARD_SIZES, type BoardItem, type Moodboard } from '../../model/moodboard';
import type { AssetRef } from '../../model/types';
import { storeAsset } from '../../persistence/assetCache';
import { safeFileName } from '../../persistence/fileExport';
import { useCollectionStore } from '../../store/collectionStore';
import { useLibraryStore } from '../../store/libraryStore';
import { useMaterialStore } from '../../store/materialStore';
import { useStatusStore } from '../../store/projectActions';
import { useProjectStore } from '../../store/projectStore';
import { useUiStore } from '../../store/uiStore';
import { assetPixels, canvasToBlob, pixelsToCanvas } from '../material/imageUtils';
import { useAssetUrl } from '../useAssetUrl';
import { canvasBlob, drawBoard, fontOf, SANS, SERIF, SWATCH_LABEL, wrapLines } from './boardCanvas';
import { measure } from './PalettesPage';
import { downloadBlob } from './pdfKit';

const DRAG = 'application/x-interior-studio-board';
type Source = { kind: BoardItem['kind']; assetId?: string; aspect?: number; label: string; source?: BoardItem['source']; fill?: string; text?: string; fontSize?: number; fontFamily?: 'sans' | 'serif'; fontWeight?: 400 | 600; ref?: AssetRef };

export function MoodboardEditor() {
  const id = useUiStore((s) => s.openBoardId);
  const board = useProjectStore((s) => s.project.moodboards.find((b) => b.id === id));
  return board ? <Editor key={board.id} initial={board} /> : null;
}

/** Natuurlijke verhouding van een opgeslagen afbeelding. */
async function aspectOf(assetId: string): Promise<number> {
  try {
    const p = await assetPixels(assetId, 64);
    return p.width / p.height;
  } catch {
    return 1;
  }
}

function ItemView({ it, selected }: { it: BoardItem; selected: boolean }) {
  const url = useAssetUrl(it.kind === 'image' ? it.cutoutAssetId || it.assetId : null);
  const style: React.CSSProperties = { left: it.x, top: it.y, width: it.w, height: it.h, transform: `rotate(${it.rotation}deg)`, opacity: it.opacity, borderRadius: it.radius ?? 0, boxShadow: it.shadow ? '0 8px 24px rgba(40,30,20,.22)' : undefined };
  if (it.kind === 'image') {
    const cr = it.crop ?? { x: 0, y: 0, w: 1, h: 1 };
    return (
      <div className={`mb-item img${selected ? ' sel' : ''}`} style={style} data-id={it.id}>
        {url && <img src={url} alt={it.source?.label ?? ''} draggable={false} style={{ width: `${100 / cr.w}%`, height: `${100 / cr.h}%`, left: `${(-cr.x / cr.w) * 100}%`, top: `${(-cr.y / cr.h) * 100}%` }} />}
      </div>
    );
  }
  if (it.kind === 'color') {
    return (
      <div className={`mb-item color${selected ? ' sel' : ''}`} style={{ ...style, background: '#fff' }} data-id={it.id}>
        <span style={{ background: it.fill, height: it.label ? `${(1 - SWATCH_LABEL) * 100}%` : '100%' }} />
        {it.label && (
          <em style={{ fontSize: Math.max(10, it.h * SWATCH_LABEL * 0.36), height: `${SWATCH_LABEL * 100}%` }}>
            {it.label}
          </em>
        )}
      </div>
    );
  }
  const text = it.kind === 'text' || it.kind === 'note';
  return (
    <div
      className={`mb-item ${it.kind}${selected ? ' sel' : ''}`}
      style={{ ...style, background: it.kind === 'text' ? 'transparent' : it.fill ?? '#fff', color: it.color, font: text ? fontOf(it) : undefined, textAlign: it.align ?? 'left', lineHeight: 1.3, padding: it.kind === 'note' ? 18 : 0 }}
      data-id={it.id}
    >
      {text && it.text}
    </div>
  );
}

type Drag =
  | { mode: 'move'; start: { x: number; y: number }; orig: Map<string, { x: number; y: number }> }
  | { mode: 'resize'; corner: 'nw' | 'ne' | 'sw' | 'se'; start: { x: number; y: number }; orig: BoardItem }
  | { mode: 'rotate'; orig: BoardItem };

function Editor({ initial }: { initial: Moodboard }) {
  const [board, setBoard] = useState<Moodboard>(initial);
  const [past, setPast] = useState<Moodboard[]>([]);
  const [future, setFuture] = useState<Moodboard[]>([]);
  const [sel, setSel] = useState<string[]>([]);
  const [zoom, setZoom] = useState(0.5);
  const [tab, setTab] = useState<'producten' | 'materialen' | 'renders' | 'uploads' | 'tekst' | 'kleuren'>('producten');
  const [guides, setGuides] = useState<{ x?: number; y?: number }>({});
  const [cropping, setCropping] = useState(false);
  const [busy, setBusy] = useState('');
  const pending = useRef<AssetRef[]>([]);
  const drag = useRef<Drag | null>(null);
  const before = useRef<Moodboard | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const project = useProjectStore((s) => s.project);
  const selected = board.items.filter((i) => sel.includes(i.id));
  const one = selected.length === 1 ? selected[0] : null;

  // Passend inzoomen bij openen.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setZoom(Math.min((r.width - 60) / initial.width, (r.height - 60) / initial.height));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Automatisch opslaan in het project (één stap per korte pauze).
  useEffect(() => {
    if (board === initial && !pending.current.length) return;
    const t = setTimeout(() => {
      useProjectStore.getState().saveMoodboard(board, pending.current, 'Moodboard bewerken');
      pending.current = [];
    }, 600);
    return () => clearTimeout(t);
  }, [board, initial]);

  /** Een wijziging met ongedaan maken. */
  const change = useCallback((fn: (b: Moodboard) => Moodboard) => {
    setBoard((b) => {
      const next = fn(b);
      if (next === b) return b;
      setPast((p) => [...p.slice(-80), b]);
      setFuture([]);
      return next;
    });
  }, []);
  const patchItems = (ids: string[], f: (i: BoardItem) => Partial<BoardItem>) => change((b) => ({ ...b, items: b.items.map((i) => (ids.includes(i.id) ? { ...i, ...f(i) } : i)) }));
  const undo = () => {
    const prev = past[past.length - 1];
    if (!prev) return;
    setFuture((f) => [board, ...f]);
    setPast((p) => p.slice(0, -1));
    setBoard(prev);
  };
  const redo = () => {
    const next = future[0];
    if (!next) return;
    setPast((p) => [...p, board]);
    setFuture((f) => f.slice(1));
    setBoard(next);
  };

  const addItem = async (s: Source, at?: { x: number; y: number }) => {
    const aspect = s.aspect ?? (s.assetId ? await aspectOf(s.assetId) : s.kind === 'color' ? 0.8 : s.kind === 'text' ? 4 : 1.4);
    const base = s.kind === 'text' ? 520 : s.kind === 'color' ? 150 : 360;
    const w = base;
    const h = s.kind === 'text' ? (s.fontSize ?? 32) * 1.6 : base / aspect;
    const x = (at?.x ?? board.width / 2) - w / 2;
    const y = (at?.y ?? board.height / 2) - h / 2;
    const it: BoardItem = {
      id: createId('it'),
      kind: s.kind,
      x: Math.round(x),
      y: Math.round(y),
      w,
      h,
      rotation: 0,
      opacity: 1,
      locked: false,
      groupId: null,
      ...(s.assetId ? { assetId: s.assetId } : {}),
      ...(s.source ? { source: s.source } : {}),
      ...(s.kind === 'color' ? { fill: s.fill ?? '#cccccc', label: s.label, radius: 4 } : {}),
      ...(s.kind === 'text' ? { text: s.text ?? 'Tekst', fontSize: s.fontSize ?? 32, fontFamily: s.fontFamily ?? 'serif', fontWeight: s.fontWeight ?? 400, color: '#2b2722', align: 'left' as const } : {}),
      ...(s.kind === 'note' ? { text: s.text ?? 'Notitie', fontSize: 22, fontFamily: 'sans' as const, color: '#2b2722', fill: '#fffaf0', radius: 6, shadow: true } : {}),
    };
    if (s.ref && !pending.current.some((r) => r.id === s.ref!.id)) pending.current.push(s.ref);
    change((b) => ({ ...b, items: [...b.items, it] }));
    setSel([it.id]);
  };

  // ── Bronnen ────────────────────────────────────────────────────────
  const library = useLibraryStore((s) => s.products);
  const matLib = useMaterialStore((s) => s.materials);
  const collections = useCollectionStore((s) => s.collections);
  const [q, setQ] = useState('');
  const [coll, setColl] = useState('');
  const products = useMemo(() => [...project.products, ...library.filter((p) => !project.products.some((x) => x.id === p.id))], [project.products, library]);
  const materials = useMemo(() => [...project.materials, ...matLib.filter((m) => !project.materials.some((x) => x.id === m.id))], [project.materials, matLib]);
  const inColl = (id: string) => !coll || collections.find((c) => c.id === coll)?.itemIds.includes(id);
  const match = (s: string) => !q || s.toLowerCase().includes(q.toLowerCase());
  const uploads = project.assets.filter((a) => a.kind === 'image' && project.moodboards.some((b) => b.items.some((i) => i.assetId === a.id && i.source?.kind === 'upload')));

  const sources: Source[] = useMemo(() => {
    if (tab === 'producten')
      return products
        .filter((p) => p.photos.length && match(`${p.name} ${p.brand}`) && inColl(p.id))
        .map((p) => ({ kind: 'image', assetId: p.photos[0].assetId, label: p.name, source: { kind: 'product', id: p.id, label: p.name }, ref: { id: p.photos[0].assetId, kind: 'photo', name: p.photos[0].name, mimeType: p.photos[0].mimeType ?? 'image/jpeg', bytes: p.photos[0].bytes ?? 0 } }));
    if (tab === 'materialen')
      return materials
        .filter((m) => match(`${m.name} ${m.brand}`) && inColl(m.id))
        .map((m) => {
          const a = m.texture?.assetId ?? m.layout?.variants[0]?.assetId ?? m.images.find((i) => i.role !== 'ambiance')?.assetId;
          return a
            ? ({ kind: 'image', assetId: a, label: m.name, source: { kind: 'material', id: m.id, label: m.name }, ref: { id: a, kind: 'texture', name: m.name, mimeType: 'image/jpeg', bytes: 0 } } as Source)
            : ({ kind: 'color', fill: m.color, label: `${m.name}\n${m.color.toUpperCase()}`, source: { kind: 'material', id: m.id, label: m.name } } as Source);
        });
    if (tab === 'renders') return project.renders.map((r) => ({ kind: 'image', assetId: r.assetId, aspect: r.width / r.height, label: r.name, source: { kind: 'render', id: r.id, label: r.name } }));
    if (tab === 'uploads') return uploads.map((a) => ({ kind: 'image', assetId: a.id, label: a.name, source: { kind: 'upload', id: null, label: a.name } }));
    return [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, products, materials, project.renders, q, coll, collections, uploads.length]);

  const upload = async (files: FileList | null) => {
    for (const f of [...(files ?? [])]) {
      if (!/^image\/(png|jpeg|webp)$/.test(f.type)) continue;
      const assetId = createId('asset');
      await storeAsset({ id: assetId, projectId: project.id, kind: 'image', mimeType: f.type, name: f.name, blob: f, createdAt: new Date().toISOString() });
      await addItem({ kind: 'image', assetId, label: f.name, source: { kind: 'upload', id: null, label: f.name }, ref: { id: assetId, kind: 'image', name: f.name, mimeType: f.type, bytes: f.size } });
    }
  };

  // ── Slepen, schalen, draaien ───────────────────────────────────────
  const toBoard = (e: { clientX: number; clientY: number }) => {
    const r = stageRef.current!.querySelector('.mb-board')!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom };
  };
  const groupMembers = (id: string) => {
    const it = board.items.find((i) => i.id === id);
    return it?.groupId ? board.items.filter((i) => i.groupId === it.groupId).map((i) => i.id) : [id];
  };
  const onItemDown = (e: RPointerEvent, id: string) => {
    if (cropping) return;
    e.stopPropagation();
    const ids = groupMembers(id);
    let next = sel;
    if (e.shiftKey) next = sel.includes(id) ? sel.filter((s) => !ids.includes(s)) : [...sel, ...ids];
    else if (!sel.includes(id)) next = ids;
    setSel(next);
    const moving = board.items.filter((i) => next.includes(i.id) && !i.locked);
    if (!moving.length) return;
    before.current = board;
    drag.current = { mode: 'move', start: toBoard(e), orig: new Map(moving.map((i) => [i.id, { x: i.x, y: i.y }])) };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const onHandleDown = (e: RPointerEvent, corner: 'nw' | 'ne' | 'sw' | 'se' | 'rot') => {
    if (!one || one.locked) return;
    e.stopPropagation();
    before.current = board;
    drag.current = corner === 'rot' ? { mode: 'rotate', orig: one } : { mode: 'resize', corner, start: toBoard(e), orig: one };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = toBoard(e);
    if (d.mode === 'move') {
      let dx = p.x - d.start.x;
      let dy = p.y - d.start.y;
      // Uitlijnen op het midden en de randen van het bord en van andere items.
      const ids = [...d.orig.keys()];
      const items = board.items.filter((i) => ids.includes(i.id));
      const bx0 = Math.min(...items.map((i) => d.orig.get(i.id)!.x)) + dx;
      const by0 = Math.min(...items.map((i) => d.orig.get(i.id)!.y)) + dy;
      const bx1 = Math.max(...items.map((i) => d.orig.get(i.id)!.x + i.w)) + dx;
      const by1 = Math.max(...items.map((i) => d.orig.get(i.id)!.y + i.h)) + dy;
      const tx = [0, board.width / 2, board.width, ...board.items.filter((i) => !ids.includes(i.id)).flatMap((i) => [i.x, i.x + i.w / 2, i.x + i.w])];
      const ty = [0, board.height / 2, board.height, ...board.items.filter((i) => !ids.includes(i.id)).flatMap((i) => [i.y, i.y + i.h / 2, i.y + i.h])];
      const tol = 6 / zoom;
      const g: { x?: number; y?: number } = {};
      if (!e.altKey) {
        for (const [edge, off] of [[bx0, 0], [(bx0 + bx1) / 2, 0], [bx1, 0]] as const) {
          const t = tx.find((v) => Math.abs(v - edge) < tol);
          if (t !== undefined) {
            dx += t - edge + off;
            g.x = t;
            break;
          }
        }
        for (const edge of [by0, (by0 + by1) / 2, by1]) {
          const t = ty.find((v) => Math.abs(v - edge) < tol);
          if (t !== undefined) {
            dy += t - edge;
            g.y = t;
            break;
          }
        }
      }
      setGuides(g);
      setBoard((b) => ({ ...b, items: b.items.map((i) => (d.orig.has(i.id) ? { ...i, x: Math.round(d.orig.get(i.id)!.x + dx), y: Math.round(d.orig.get(i.id)!.y + dy) } : i)) }));
    } else if (d.mode === 'resize') {
      const o = d.orig;
      let dx = p.x - d.start.x;
      let dy = p.y - d.start.y;
      const sx = d.corner.includes('e') ? 1 : -1;
      const sy = d.corner.includes('s') ? 1 : -1;
      let w = Math.max(20, o.w + sx * dx);
      let h = Math.max(20, o.h + sy * dy);
      if (o.kind === 'image' || o.kind === 'color' || e.shiftKey) {
        const ratio = o.w / o.h;
        if (Math.abs(dx) > Math.abs(dy)) h = w / ratio;
        else w = h * ratio;
      }
      dx = (w - o.w) * sx;
      dy = (h - o.h) * sy;
      setBoard((b) => ({ ...b, items: b.items.map((i) => (i.id === o.id ? { ...i, w: Math.round(w), h: Math.round(h), x: Math.round(sx < 0 ? o.x - (w - o.w) : o.x), y: Math.round(sy < 0 ? o.y - (h - o.h) : o.y) } : i)) }));
    } else {
      const o = d.orig;
      let a = (Math.atan2(p.y - (o.y + o.h / 2), p.x - (o.x + o.w / 2)) * 180) / Math.PI + 90;
      if (e.shiftKey) a = Math.round(a / 15) * 15;
      if (Math.abs(a) < 2) a = 0;
      setBoard((b) => ({ ...b, items: b.items.map((i) => (i.id === o.id ? { ...i, rotation: Math.round(a * 10) / 10 } : i)) }));
    }
  };
  const onUp = () => {
    if (drag.current && before.current && before.current !== board) {
      setPast((p) => [...p.slice(-80), before.current!]);
      setFuture([]);
    }
    drag.current = null;
    before.current = null;
    setGuides({});
  };

  // ── Acties op de selectie ──────────────────────────────────────────
  const del = () => {
    if (!sel.length) return;
    change((b) => ({ ...b, items: b.items.filter((i) => !sel.includes(i.id) || i.locked) }));
    setSel([]);
  };
  const duplicate = () => {
    if (!selected.length) return;
    const gmap = new Map<string, string>();
    const copies = selected.map((i) => ({ ...structuredClone(i), id: createId('it'), x: i.x + 24, y: i.y + 24, locked: false, groupId: i.groupId ? gmap.get(i.groupId) ?? gmap.set(i.groupId, createId('grp')).get(i.groupId)! : null }));
    change((b) => ({ ...b, items: [...b.items, ...copies] }));
    setSel(copies.map((c) => c.id));
  };
  const order = (how: 'front' | 'back' | 'up' | 'down') =>
    change((b) => {
      const items = [...b.items];
      if (how === 'front') return { ...b, items: [...items.filter((i) => !sel.includes(i.id)), ...items.filter((i) => sel.includes(i.id))] };
      if (how === 'back') return { ...b, items: [...items.filter((i) => sel.includes(i.id)), ...items.filter((i) => !sel.includes(i.id))] };
      const idx = items.map((i, k) => (sel.includes(i.id) ? k : -1)).filter((k) => k >= 0);
      for (const k of how === 'up' ? idx.reverse() : idx) {
        const t = how === 'up' ? k + 1 : k - 1;
        if (t < 0 || t >= items.length || sel.includes(items[t].id)) continue;
        [items[k], items[t]] = [items[t], items[k]];
      }
      return { ...b, items };
    });
  const align = (how: 'l' | 'c' | 'r' | 't' | 'm' | 'b') => {
    const ref = selected.length > 1 ? { x0: Math.min(...selected.map((i) => i.x)), x1: Math.max(...selected.map((i) => i.x + i.w)), y0: Math.min(...selected.map((i) => i.y)), y1: Math.max(...selected.map((i) => i.y + i.h)) } : { x0: 0, x1: board.width, y0: 0, y1: board.height };
    patchItems(sel, (i) =>
      how === 'l' ? { x: ref.x0 } : how === 'c' ? { x: Math.round((ref.x0 + ref.x1) / 2 - i.w / 2) } : how === 'r' ? { x: ref.x1 - i.w } : how === 't' ? { y: ref.y0 } : how === 'm' ? { y: Math.round((ref.y0 + ref.y1) / 2 - i.h / 2) } : { y: ref.y1 - i.h },
    );
  };
  const distribute = (axis: 'x' | 'y') => {
    if (selected.length < 3) return;
    const s = [...selected].sort((a, b) => a[axis] - b[axis]);
    const size = axis === 'x' ? 'w' : 'h';
    const span = s[s.length - 1][axis] + s[s.length - 1][size] - s[0][axis];
    const gap = (span - s.reduce((t, i) => t + i[size], 0)) / (s.length - 1);
    let pos = s[0][axis];
    const target = new Map<string, number>();
    for (const i of s) {
      target.set(i.id, Math.round(pos));
      pos += i[size] + gap;
    }
    patchItems(sel, (i) => ({ [axis]: target.get(i.id) }));
  };
  const group = () => {
    if (selected.length < 2) return;
    const g = createId('grp');
    patchItems(sel, () => ({ groupId: g }));
  };
  const ungroup = () => patchItems(sel, () => ({ groupId: null }));

  const cutout = async () => {
    if (!one?.assetId) return;
    setBusy('Achtergrond verwijderen…');
    try {
      const px = await assetPixels(one.assetId, 1600);
      const r = removeBackground(px);
      const blob = await canvasToBlob(pixelsToCanvas(r.pixels), true);
      const assetId = createId('asset');
      await storeAsset({ id: assetId, projectId: project.id, kind: 'image', mimeType: 'image/png', name: `${one.source?.label ?? 'afbeelding'} zonder achtergrond.png`, blob, createdAt: new Date().toISOString() });
      pending.current.push({ id: assetId, kind: 'image', name: 'zonder achtergrond.png', mimeType: 'image/png', bytes: blob.size });
      patchItems([one.id], () => ({ cutoutAssetId: assetId }));
      useStatusStore.getState().setMessage(r.uniform ? `Achtergrond verwijderd (${Math.round(r.removed * 100)}% van het beeld). Het origineel blijft bewaard.` : 'Let op: de achtergrond is niet egaal, het resultaat kan onvolledig zijn. Herstel het origineel als het niet goed is.');
    } catch {
      useStatusStore.getState().setMessage('Achtergrond verwijderen is niet gelukt.');
    } finally {
      setBusy('');
    }
  };

  const paletteFromImages = async () => {
    const imgs = board.items.filter((i) => i.kind === 'image');
    if (!imgs.length) return;
    setBusy('Kleuren meten…');
    const cols = (await Promise.all(imgs.map((i) => measure(i.cutoutAssetId || i.assetId!, true)))).flat();
    const pal = mergePalettes(cols, 6);
    change((b) => ({ ...b, palette: pal.map((c) => ({ color: c.hex, label: c.hex.toUpperCase() })) }));
    setBusy('');
  };
  const paletteToBoard = () => {
    const sw = 130;
    const items: BoardItem[] = board.palette.map((p, i) => ({ id: createId('it'), kind: 'color', x: 70 + i * (sw + 18), y: board.height - 70 - sw * 1.25, w: sw, h: sw * 1.25, rotation: 0, opacity: 1, locked: false, groupId: null, fill: p.color, label: p.label, radius: 4 }));
    change((b) => ({ ...b, items: [...b.items, ...items] }));
  };
  const autoLayout = async (style: LayoutStyle) => {
    const inputs = board.items.map((i) => ({ id: i.id, kind: i.kind, aspect: i.w / i.h }));
    const r = suggestLayout(inputs, board.width, board.height, style);
    change((b) => ({ ...b, items: b.items.map((i) => (r.has(i.id) ? { ...i, ...roundRect(r.get(i.id)!), rotation: 0 } : i)) }));
  };

  const exportAs = async (fmt: 'png' | 'jpg' | 'pdf') => {
    setBusy('Exporteren…');
    try {
      const canvas = await drawBoard(board, fmt === 'pdf' ? 2 : 2);
      const name = `${safeFileName(board.name)}`;
      if (fmt === 'pdf') {
        const landscape = board.width >= board.height;
        // A3 op de lange zijde (420 mm); de korte zijde volgt de verhouding van het bord.
        const wmm = landscape ? 420 : (420 * board.width) / board.height;
        const hmm = (wmm * board.height) / board.width;
        const pdf = new jsPDF({ unit: 'mm', format: [wmm, hmm], orientation: landscape ? 'landscape' : 'portrait' });
        pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, wmm, hmm);
        downloadBlob(pdf.output('blob'), `${name}.pdf`);
      } else downloadBlob(await canvasBlob(canvas, fmt === 'png' ? 'image/png' : 'image/jpeg'), `${name}.${fmt}`);
    } finally {
      setBusy('');
    }
  };

  // Sneltoetsen in de editor (de werkruimte-sneltoetsen zijn hier uit).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return;
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && k === 'a') {
        e.preventDefault();
        setSel(board.items.map((i) => i.id));
      } else if (mod && k === 'd') {
        e.preventDefault();
        duplicate();
      } else if (mod && k === 'g') {
        e.preventDefault();
        if (e.shiftKey) ungroup();
        else group();
      } else if (k === 'delete' || k === 'backspace') del();
      else if (k === 'escape') {
        if (cropping) setCropping(false);
        else if (sel.length) setSel([]);
        else close();
      } else if (k.startsWith('arrow') && sel.length) {
        e.preventDefault();
        const st = e.shiftKey ? 10 : 1;
        patchItems(sel, (i) => (i.locked ? {} : { x: i.x + (k === 'arrowleft' ? -st : k === 'arrowright' ? st : 0), y: i.y + (k === 'arrowup' ? -st : k === 'arrowdown' ? st : 0) }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const close = () => {
    useProjectStore.getState().saveMoodboard(board, pending.current, 'Moodboard bewerken');
    pending.current = [];
    useUiStore.getState().setOpenBoard(null);
  };
  const areas = project.elements.filter((e) => e.type === 'area');

  return (
    <div className="mb-editor" role="dialog" aria-label={`Moodboard ${board.name}`}>
      <header className="mb-top">
        <input className="mb-name" value={board.name} onChange={(e) => setBoard({ ...board, name: e.target.value })} aria-label="Naam moodboard" />
        <select value={board.variantId ?? ''} onChange={(e) => change((b) => ({ ...b, variantId: e.target.value || null }))} aria-label="Variant van het moodboard">
          <option value="">Alle varianten</option>
          {project.variants.map((v) => (
            <option key={v.id} value={v.id}>{v.name}</option>
          ))}
        </select>
        <select value={board.roomId ?? ''} onChange={(e) => change((b) => ({ ...b, roomId: e.target.value || null }))} aria-label="Ruimte van het moodboard">
          <option value="">Hele woning</option>
          {areas.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>
        <span className="mb-sep" />
        <button type="button" className="icon-btn" onClick={undo} disabled={!past.length} aria-label="Ongedaan maken" data-tip="Ongedaan maken  ⌘Z">
          <Undo2 size={15} />
        </button>
        <button type="button" className="icon-btn" onClick={redo} disabled={!future.length} aria-label="Opnieuw" data-tip="Opnieuw  ⇧⌘Z">
          <Redo2 size={15} />
        </button>
        <span className="mb-sep" />
        <button type="button" className="icon-btn" onClick={() => setZoom((z) => Math.max(0.1, z / 1.2))} aria-label="Uitzoomen">
          <ZoomOut size={15} />
        </button>
        <span className="mono small">{Math.round(zoom * 100)}%</span>
        <button type="button" className="icon-btn" onClick={() => setZoom((z) => Math.min(3, z * 1.2))} aria-label="Inzoomen">
          <ZoomIn size={15} />
        </button>
        <span className="mb-sep" />
        <label className="mb-menu">
          <Sparkles size={14} />
          <select value="" onChange={(e) => e.target.value && void autoLayout(e.target.value as LayoutStyle)} aria-label="Indeling voorstellen">
            <option value="">Indeling voorstellen…</option>
            {LAYOUT_STYLES.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
        </label>
        <label className="mb-menu">
          <Download size={14} />
          <select value="" onChange={(e) => e.target.value && void exportAs(e.target.value as 'png' | 'jpg' | 'pdf')} aria-label="Moodboard exporteren">
            <option value="">Exporteren…</option>
            <option value="png">PNG</option>
            <option value="jpg">JPG</option>
            <option value="pdf">PDF</option>
          </select>
        </label>
        <span className="spacer" />
        {busy && <span className="muted small">{busy}</span>}
        <span className="muted small">Automatisch opgeslagen</span>
        <button type="button" className="btn primary small" onClick={close}>
          <X size={13} /> Sluiten
        </button>
      </header>
      <div className="mb-body">
        <aside className="mb-side">
          <nav className="mb-tabs">
            {(['producten', 'materialen', 'renders', 'uploads', 'tekst', 'kleuren'] as const).map((t) => (
              <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>
                {t[0].toUpperCase() + t.slice(1)}
              </button>
            ))}
          </nav>
          {(tab === 'producten' || tab === 'materialen') && (
            <div className="mb-filter">
              <label className="pp-search">
                <Search size={12} />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Zoeken" aria-label="Bibliotheek doorzoeken" />
              </label>
              <select value={coll} onChange={(e) => setColl(e.target.value)} aria-label="Collectie">
                <option value="">Alle</option>
                {collections.filter((c) => c.kind === (tab === 'producten' ? 'product' : 'material')).map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          )}
          {tab === 'uploads' && (
            <label className="drop-zone small">
              <ImagePlus size={18} />
              <span>Inspiratiefoto's of eigen afbeeldingen</span>
              <input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden aria-label="Afbeeldingen uploaden" onChange={(e) => void upload(e.target.files)} />
            </label>
          )}
          {tab === 'tekst' && (
            <div className="mb-textbtns">
              <button type="button" className="btn" onClick={() => void addItem({ kind: 'text', label: 'Titel', text: 'Titel van het concept', fontSize: 64, fontFamily: 'serif' })} style={{ fontFamily: SERIF, fontSize: 20 }}>
                Titel
              </button>
              <button type="button" className="btn" onClick={() => void addItem({ kind: 'text', label: 'Ondertitel', text: 'ONDERTITEL', fontSize: 20, fontFamily: 'sans', fontWeight: 600 })} style={{ fontFamily: SANS, letterSpacing: 2, fontSize: 11 }}>
                ONDERTITEL
              </button>
              <button type="button" className="btn" onClick={() => void addItem({ kind: 'text', label: 'Tekst', text: 'Beschrijving van sfeer, materialen en kleuren.', fontSize: 22, fontFamily: 'sans' })}>
                <Type size={13} /> Tekst
              </button>
              <button type="button" className="btn" onClick={() => void addItem({ kind: 'note', label: 'Notitie', text: 'Notitie' })}>
                <StickyNote size={13} /> Notitie
              </button>
            </div>
          )}
          {tab === 'kleuren' && (
            <div className="mb-colors">
              <label className="mb-addcolor">
                <input type="color" defaultValue="#7d7a5c" id="mb-color" aria-label="Kleur kiezen" />
                <button type="button" className="btn small" onClick={() => { const v = (document.getElementById('mb-color') as HTMLInputElement).value; void addItem({ kind: 'color', fill: v, label: v.toUpperCase() }); }}>
                  Kleurstaal toevoegen
                </button>
              </label>
              <button type="button" className="btn small wide" onClick={() => void paletteFromImages()} disabled={!board.items.some((i) => i.kind === 'image')}>
                <Sparkles size={13} /> Palet uit de beelden op het bord
              </button>
              <div className="mb-palette">
                {board.palette.map((p, i) => (
                  <span key={i} className="mini-swatch big" style={{ background: p.color }} title={p.label} onClick={() => void addItem({ kind: 'color', fill: p.color, label: p.label })} />
                ))}
              </div>
              {board.palette.length > 0 && (
                <button type="button" className="btn small wide" onClick={paletteToBoard}>
                  Palet op het bord plaatsen
                </button>
              )}
              <p className="muted small">Gemeten uit de afbeeldingen (geen fabrikantcodes). Klik op een kleur om hem als staal toe te voegen.</p>
            </div>
          )}
          <div className="mb-sources">
            {sources.map((s, i) => (
              <SourceTile key={`${s.assetId ?? s.fill}-${i}`} s={s} onAdd={() => void addItem(s)} />
            ))}
            {['producten', 'materialen', 'renders', 'uploads'].includes(tab) && sources.length === 0 && (
              <p className="muted small">{tab === 'renders' ? 'Nog geen opgeslagen renders. Maak er een via Visualiseren → Renderen en kies “Opslaan in project”.' : tab === 'uploads' ? 'Nog geen eigen afbeeldingen.' : 'Niets gevonden.'}</p>
            )}
          </div>
        </aside>
        <div
          className="mb-stage"
          ref={stageRef}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerDown={() => !cropping && setSel([])}
          onDragOver={(e) => e.dataTransfer.types.includes(DRAG) && e.preventDefault()}
          onDrop={(e) => {
            const raw = e.dataTransfer.getData(DRAG);
            if (!raw) return;
            e.preventDefault();
            void addItem(JSON.parse(raw) as Source, toBoard(e));
          }}
          onWheel={(e) => {
            if (e.ctrlKey || e.metaKey) setZoom((z) => Math.min(3, Math.max(0.1, z * (e.deltaY < 0 ? 1.08 : 1 / 1.08))));
          }}
        >
          <div className="mb-board-wrap" style={{ width: board.width * zoom, height: board.height * zoom }}>
            <div className="mb-board" style={{ width: board.width, height: board.height, background: board.background, transform: `scale(${zoom})` }} data-testid="moodboard-canvas">
              {board.items.map((it) => (
                <div key={it.id} onPointerDown={(e) => onItemDown(e, it.id)} onDoubleClick={() => one?.kind === 'image' && setCropping(true)}>
                  <ItemView it={it} selected={sel.includes(it.id)} />
                </div>
              ))}
              {guides.x !== undefined && <div className="mb-guide v" style={{ left: guides.x }} />}
              {guides.y !== undefined && <div className="mb-guide h" style={{ top: guides.y }} />}
              {one && !cropping && (
                <div className="mb-handles" style={{ left: one.x, top: one.y, width: one.w, height: one.h, transform: `rotate(${one.rotation}deg)` }}>
                  {(['nw', 'ne', 'sw', 'se'] as const).map((c) => (
                    <span key={c} className={`h ${c}`} style={{ transform: `scale(${1 / zoom})` }} onPointerDown={(e) => onHandleDown(e, c)} />
                  ))}
                  <span className="h rot" style={{ transform: `scale(${1 / zoom})` }} onPointerDown={(e) => onHandleDown(e, 'rot')} />
                </div>
              )}
              {selected.length > 1 &&
                selected.map((i) => <div key={i.id} className="mb-multisel" style={{ left: i.x, top: i.y, width: i.w, height: i.h, transform: `rotate(${i.rotation}deg)` }} />)}
            </div>
          </div>
          {board.items.length === 0 && (
            <div className="mb-empty">
              <h3>Leeg moodboard</h3>
              <p>Sleep productfoto's, materiaalstalen, renders of eigen afbeeldingen uit de lijst links op het bord, of klik erop. Voeg tekst en kleurstalen toe en laat een indeling voorstellen.</p>
            </div>
          )}
        </div>
        <aside className="mb-props">
          {!selected.length && (
            <>
              <h4>Bord</h4>
              <div className="field-row">
                <label>Formaat</label>
                <select
                  value={BOARD_SIZES.find((s) => s.width === board.width && s.height === board.height)?.id ?? ''}
                  onChange={(e) => {
                    const s = BOARD_SIZES.find((x) => x.id === e.target.value);
                    if (s) change((b) => ({ ...b, width: s.width, height: s.height }));
                  }}
                  aria-label="Formaat bord"
                >
                  {BOARD_SIZES.map((s) => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </select>
              </div>
              <div className="field-row">
                <label>Achtergrond</label>
                <input type="color" value={board.background} onChange={(e) => change((b) => ({ ...b, background: e.target.value }))} aria-label="Achtergrondkleur" />
              </div>
              <div className="mb-bgs">
                {['#f4f1ec', '#ffffff', '#ebe4d8', '#d9d6cc', '#2b2722', '#3e4436'].map((c) => (
                  <button key={c} type="button" style={{ background: c }} aria-label={`Achtergrond ${c}`} onClick={() => change((b) => ({ ...b, background: c }))} />
                ))}
              </div>
            </>
          )}
          {one && (
            <>
              <h4>{one.kind === 'image' ? one.source?.label || 'Afbeelding' : one.kind === 'color' ? 'Kleurstaal' : one.kind === 'note' ? 'Notitie' : 'Tekst'}</h4>
              <div className="mb-geom">
                {(['x', 'y', 'w', 'h'] as const).map((k) => (
                  <label key={k}>
                    {k.toUpperCase()}
                    <input type="number" value={Math.round(one[k])} onChange={(e) => patchItems([one.id], () => ({ [k]: Math.max(k === 'w' || k === 'h' ? 10 : -5000, Number(e.target.value) || 0) }))} aria-label={`Item ${k}`} />
                  </label>
                ))}
                <label>
                  °
                  <input type="number" value={one.rotation} onChange={(e) => patchItems([one.id], () => ({ rotation: Number(e.target.value) || 0 }))} aria-label="Rotatie" />
                </label>
              </div>
              <div className="field-row">
                <label>Dekking</label>
                <input type="range" min={0.1} max={1} step={0.05} value={one.opacity} onChange={(e) => patchItems([one.id], () => ({ opacity: Number(e.target.value) }))} aria-label="Dekking" />
              </div>
              {one.kind !== 'text' && (
                <div className="field-row">
                  <label>Afronding</label>
                  <input type="range" min={0} max={200} step={1} value={one.radius ?? 0} onChange={(e) => patchItems([one.id], () => ({ radius: Number(e.target.value) }))} aria-label="Afronding hoeken" />
                </div>
              )}
              <label className="check">
                <input type="checkbox" checked={!!one.shadow} onChange={(e) => patchItems([one.id], () => ({ shadow: e.target.checked }))} /> Zachte schaduw
              </label>
              {one.kind === 'image' && (
                <>
                  <div className="mb-row">
                    <button type="button" className={`btn small${cropping ? ' on' : ''}`} onClick={() => setCropping(!cropping)}>
                      <Crop size={13} /> Uitsnijden
                    </button>
                    <button type="button" className="btn small" onClick={() => void cutout()} disabled={!!busy}>
                      <Eraser size={13} /> Achtergrond weg
                    </button>
                  </div>
                  {one.cutoutAssetId && (
                    <button type="button" className="btn small wide" onClick={() => patchItems([one.id], () => ({ cutoutAssetId: null }))}>
                      Origineel herstellen
                    </button>
                  )}
                  {cropping && (
                    <CropControls
                      it={one}
                      onChange={(crop) =>
                        patchItems([one.id], (i) => {
                          // Verhouding van het hele beeld uit de huidige uitsnede, dan de nieuwe hoogte bij dezelfde breedte.
                          const old = i.crop ?? { x: 0, y: 0, w: 1, h: 1 };
                          const imgAspect = (i.w / i.h) * (old.h / old.w);
                          return { crop, h: Math.max(10, Math.round(i.w / (imgAspect * (crop.w / crop.h)))) };
                        })
                      }
                    />
                  )}
                </>
              )}
              {(one.kind === 'text' || one.kind === 'note') && (
                <>
                  <textarea className="mb-text" value={one.text ?? ''} onChange={(e) => patchItems([one.id], () => ({ text: e.target.value }))} rows={4} aria-label="Tekst" />
                  <div className="mb-row">
                    <select value={one.fontFamily ?? 'sans'} onChange={(e) => patchItems([one.id], () => ({ fontFamily: e.target.value as 'sans' | 'serif' }))} aria-label="Lettertype">
                      <option value="serif">Schreef</option>
                      <option value="sans">Schreefloos</option>
                    </select>
                    <input type="number" min={8} max={300} value={one.fontSize ?? 28} onChange={(e) => patchItems([one.id], () => ({ fontSize: Number(e.target.value) || 28 }))} aria-label="Lettergrootte" />
                    <select value={one.fontWeight ?? 400} onChange={(e) => patchItems([one.id], () => ({ fontWeight: Number(e.target.value) as 400 | 600 }))} aria-label="Gewicht">
                      <option value={400}>Normaal</option>
                      <option value={600}>Vet</option>
                    </select>
                  </div>
                  <div className="mb-row">
                    <input type="color" value={one.color ?? '#2b2722'} onChange={(e) => patchItems([one.id], () => ({ color: e.target.value }))} aria-label="Tekstkleur" />
                    {(['left', 'center', 'right'] as const).map((a) => (
                      <button key={a} type="button" className={`btn small${(one.align ?? 'left') === a ? ' on' : ''}`} onClick={() => patchItems([one.id], () => ({ align: a }))}>
                        {a === 'left' ? 'Links' : a === 'center' ? 'Midden' : 'Rechts'}
                      </button>
                    ))}
                  </div>
                </>
              )}
              {(one.kind === 'color' || one.kind === 'note') && (
                <div className="field-row">
                  <label>Kleur</label>
                  <input type="color" value={one.fill ?? '#ffffff'} onChange={(e) => patchItems([one.id], (i) => ({ fill: e.target.value, ...(i.kind === 'color' && i.label?.startsWith('#') ? { label: e.target.value.toUpperCase() } : {}) }))} aria-label="Vulkleur" />
                </div>
              )}
              {one.kind === 'color' && (
                <div className="field-row">
                  <label>Label</label>
                  <input className="input text" value={one.label ?? ''} onChange={(e) => patchItems([one.id], () => ({ label: e.target.value }))} aria-label="Label kleurstaal" />
                </div>
              )}
            </>
          )}
          {selected.length > 0 && (
            <>
              <h4>Schikken</h4>
              <div className="mb-iconrow">
                <IconB tip="Links uitlijnen" onClick={() => align('l')}><AlignStartVertical size={14} /></IconB>
                <IconB tip="Horizontaal centreren" onClick={() => align('c')}><AlignCenterVertical size={14} /></IconB>
                <IconB tip="Rechts uitlijnen" onClick={() => align('r')}><AlignEndVertical size={14} /></IconB>
                <IconB tip="Boven uitlijnen" onClick={() => align('t')}><AlignStartHorizontal size={14} /></IconB>
                <IconB tip="Verticaal centreren" onClick={() => align('m')}><AlignCenterHorizontal size={14} /></IconB>
                <IconB tip="Onder uitlijnen" onClick={() => align('b')}><AlignEndHorizontal size={14} /></IconB>
              </div>
              <p className="muted small">{selected.length > 1 ? 'Ten opzichte van elkaar.' : 'Ten opzichte van het bord.'}</p>
              {selected.length > 2 && (
                <div className="mb-row">
                  <button type="button" className="btn small" onClick={() => distribute('x')}>Horizontaal verdelen</button>
                  <button type="button" className="btn small" onClick={() => distribute('y')}>Verticaal verdelen</button>
                </div>
              )}
              <div className="mb-iconrow">
                <IconB tip="Bovenop" onClick={() => order('front')}><ArrowUpToLine size={14} /></IconB>
                <IconB tip="Laag omhoog" onClick={() => order('up')}><ChevronUp size={14} /></IconB>
                <IconB tip="Laag omlaag" onClick={() => order('down')}><ChevronDown size={14} /></IconB>
                <IconB tip="Onderop" onClick={() => order('back')}><ArrowDownToLine size={14} /></IconB>
                <IconB tip="Groeperen  ⌘G" onClick={group}><Group size={14} /></IconB>
                <IconB tip="Groep opheffen  ⇧⌘G" onClick={ungroup}><Ungroup size={14} /></IconB>
                <IconB tip={selected.every((i) => i.locked) ? 'Ontgrendelen' : 'Vergrendelen'} onClick={() => patchItems(sel, () => ({ locked: !selected.every((i) => i.locked) }))}>
                  {selected.every((i) => i.locked) ? <LockOpen size={14} /> : <Lock size={14} />}
                </IconB>
                <IconB tip="Dupliceren  ⌘D" onClick={duplicate}><Copy size={14} /></IconB>
                <IconB tip="Verwijderen  ⌫" onClick={del}><Trash2 size={14} /></IconB>
              </div>
            </>
          )}
          <h4>Lagen</h4>
          <ol className="mb-layers" data-testid="moodboard-layers">
            {[...board.items].reverse().map((i) => (
              <li key={i.id} className={sel.includes(i.id) ? 'on' : ''}>
                <button type="button" onClick={(e) => setSel(e.shiftKey ? [...sel, i.id] : [i.id])}>
                  {i.kind === 'image' ? '▣' : i.kind === 'color' ? '■' : i.kind === 'note' ? '✎' : 'T'} {i.kind === 'image' ? i.source?.label || 'Afbeelding' : i.kind === 'color' ? i.label || i.fill : (i.text ?? '').slice(0, 28) || 'Tekst'}
                </button>
                {i.groupId && <span className="badge">groep</span>}
                {i.locked && <Lock size={11} />}
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </div>
  );
}

const roundRect = (r: { x: number; y: number; w: number; h: number }) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) });

function IconB({ tip, onClick, children }: { tip: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" className="icon-btn" onClick={onClick} aria-label={tip} data-tip={tip}>
      {children}
    </button>
  );
}

function SourceTile({ s, onAdd }: { s: Source; onAdd: () => void }) {
  const url = useAssetUrl(s.assetId);
  return (
    <button
      type="button"
      className="mb-source"
      draggable
      onDragStart={(e) => e.dataTransfer.setData(DRAG, JSON.stringify(s))}
      onClick={onAdd}
      title={`${s.label} — klik of sleep naar het bord`}
    >
      {s.kind === 'image' ? url ? <img src={url} alt={s.label} draggable={false} /> : <span className="asset-ph" /> : <span className="mb-src-color" style={{ background: s.fill }} />}
      <span>{s.label.split('\n')[0]}</span>
    </button>
  );
}

/** Uitsnede als randen in procenten; de verhouding van het item volgt de uitsnede. */
function CropControls({ it, onChange }: { it: BoardItem; onChange: (c: { x: number; y: number; w: number; h: number }) => void }) {
  const c = it.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const left = c.x;
  const top = c.y;
  const right = 1 - c.x - c.w;
  const bottom = 1 - c.y - c.h;
  const set = (l: number, t: number, r: number, b: number) => onChange({ x: l, y: t, w: Math.max(0.05, 1 - l - r), h: Math.max(0.05, 1 - t - b) });
  const row = (label: string, v: number, f: (n: number) => void) => (
    <div className="field-row">
      <label>{label}</label>
      <input type="range" min={0} max={0.45} step={0.01} value={v} onChange={(e) => f(Number(e.target.value))} aria-label={`Uitsnede ${label}`} />
      <span className="mono small">{Math.round(v * 100)}%</span>
    </div>
  );
  return (
    <div className="mb-crop">
      {row('Links', left, (n) => set(n, top, right, bottom))}
      {row('Rechts', right, (n) => set(left, top, n, bottom))}
      {row('Boven', top, (n) => set(left, n, right, bottom))}
      {row('Onder', bottom, (n) => set(left, top, right, n))}
      <button type="button" className="btn small" onClick={() => onChange({ x: 0, y: 0, w: 1, h: 1 })}>
        Uitsnede herstellen
      </button>
    </div>
  );
}

// Voor de presentatie en miniaturen.
export { drawBoard, wrapLines };
