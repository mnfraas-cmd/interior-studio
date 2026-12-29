import { useEffect, useState } from 'react';
import { Copy, LayoutDashboard, Pencil, Plus, Trash2 } from 'lucide-react';
import { createId } from '../../core/ids';
import { BOARD_SIZES, newMoodboard, type Moodboard } from '../../model/moodboard';
import { askConfirm } from '../../store/confirmStore';
import { useProjectStore } from '../../store/projectStore';
import { useUiStore } from '../../store/uiStore';
import { drawBoard } from './boardCanvas';
import { Empty, PageHeader } from './common';

const thumbs = new Map<string, string>();

function BoardThumb({ board }: { board: Moodboard }) {
  const key = `${board.id}:${board.updatedAt}:${board.items.length}`;
  const [url, setUrl] = useState(thumbs.get(key) ?? null);
  useEffect(() => {
    if (thumbs.has(key)) return setUrl(thumbs.get(key)!);
    let off = false;
    void drawBoard(board, 360 / board.width).then((c) => {
      const u = c.toDataURL('image/jpeg', 0.8);
      thumbs.set(key, u);
      if (!off) setUrl(u);
    });
    return () => {
      off = true;
    };
  }, [key, board]);
  return url ? <img src={url} alt={`Moodboard ${board.name}`} className="board-thumb" /> : <div className="board-thumb asset-ph" style={{ background: board.background }} />;
}

/** Moodboards per woning, ruimte en ontwerpvariant. */
export function MoodboardsPage() {
  const project = useProjectStore((s) => s.project);
  const [variant, setVariant] = useState('');
  const [room, setRoom] = useState('');
  const [name, setName] = useState('');
  const [size, setSize] = useState('a3l');
  const areas = project.elements.filter((e) => e.type === 'area');
  const boards = project.moodboards.filter((b) => (!variant || (variant === '__alle' ? !b.variantId : b.variantId === variant)) && (!room || (room === '__woning' ? !b.roomId : b.roomId === room)));
  const create = () => {
    const s = BOARD_SIZES.find((x) => x.id === size)!;
    const v = project.variants.find((x) => x.id === project.activeVariantId);
    const b = { ...newMoodboard(createId('board'), name.trim() || `Moodboard ${v?.name ?? ''}`.trim(), project.activeVariantId, room && room !== '__woning' ? room : null), width: s.width, height: s.height };
    useProjectStore.getState().saveMoodboard(b, [], 'Moodboard maken');
    setName('');
    useUiStore.getState().setOpenBoard(b.id);
  };
  return (
    <div className="pp">
      <PageHeader title="Moodboards" subtitle="Stel moodboards samen uit je eigen producten, materialen, renders en inspiratiefoto's. Per woning, ruimte en ontwerpvariant.">
        <div className="new-variant">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Naam van het moodboard" aria-label="Naam nieuw moodboard" onKeyDown={(e) => e.key === 'Enter' && create()} />
          <select value={size} onChange={(e) => setSize(e.target.value)} aria-label="Formaat nieuw moodboard">
            {BOARD_SIZES.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
          <button type="button" className="btn primary" onClick={create}>
            <Plus size={14} /> Nieuw moodboard
          </button>
        </div>
      </PageHeader>
      <div className="pp-filters">
        <select value={variant} onChange={(e) => setVariant(e.target.value)} aria-label="Filter op variant">
          <option value="">Alle moodboards</option>
          <option value="__alle">Voor alle varianten</option>
          {project.variants.map((v) => (
            <option key={v.id} value={v.id}>{v.name}</option>
          ))}
        </select>
        <select value={room} onChange={(e) => setRoom(e.target.value)} aria-label="Filter op ruimte">
          <option value="">Alle ruimtes</option>
          <option value="__woning">Hele woning</option>
          {areas.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>
      </div>
      {project.moodboards.length === 0 ? (
        <Empty title="Nog geen moodboards">
          <p>
            <LayoutDashboard size={14} /> Maak een moodboard en sleep er productfoto's, vloer- en behangstalen, verfkleuren, renders en eigen afbeeldingen op.
          </p>
        </Empty>
      ) : (
        <div className="board-grid">
          {boards.map((b) => (
            <article key={b.id} className="board-card" data-testid={`board-${b.name}`}>
              <button type="button" className="board-open" onClick={() => useUiStore.getState().setOpenBoard(b.id)} aria-label={`${b.name} openen`}>
                <BoardThumb board={b} />
              </button>
              <div className="board-meta">
                <strong>{b.name}</strong>
                <span className="muted small">
                  {b.variantId ? project.variants.find((v) => v.id === b.variantId)?.name : 'Alle varianten'} · {b.roomId ? areas.find((a) => a.id === b.roomId)?.name ?? 'ruimte' : 'Hele woning'} · {b.items.length} items
                </span>
              </div>
              <div className="board-actions">
                <button type="button" className="icon-btn" onClick={() => useUiStore.getState().setOpenBoard(b.id)} aria-label="Bewerken">
                  <Pencil size={13} />
                </button>
                <button type="button" className="icon-btn" onClick={() => useProjectStore.getState().saveMoodboard({ ...structuredClone(b), id: createId('board'), name: `${b.name} (kopie)` }, [], 'Moodboard dupliceren')} aria-label="Dupliceren">
                  <Copy size={13} />
                </button>
                <button type="button" className="icon-btn" onClick={async () => (await askConfirm({ title: 'Moodboard verwijderen', message: `“${b.name}” verwijderen?`, confirmLabel: 'Verwijderen', danger: true })) && useProjectStore.getState().removeMoodboard(b.id)} aria-label="Verwijderen">
                  <Trash2 size={13} />
                </button>
              </div>
            </article>
          ))}
          {boards.length === 0 && <p className="muted">Geen moodboards met dit filter.</p>}
        </div>
      )}
    </div>
  );
}
