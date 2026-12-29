import { useEffect } from 'react';
import { useConfirmStore } from '../store/confirmStore';

export function ConfirmDialog() {
  const request = useConfirmStore((s) => s.request);
  const close = useConfirmStore((s) => s.close);

  useEffect(() => {
    if (!request) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close(false);
      if (e.key === 'Enter') close(true);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [request, close]);

  if (!request) return null;
  return (
    <div className="dialog-backdrop" style={{ zIndex: 200 }} onMouseDown={(e) => e.target === e.currentTarget && close(false)}>
      <div className="dialog confirm" role="alertdialog" aria-modal="true" aria-label={request.title}>
        <header>{request.title}</header>
        <div className="dialog-body" style={{ padding: '14px' }}>
          <p className="muted" style={{ margin: 0 }}>{request.message}</p>
        </div>
        <footer style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={() => close(false)}>{request.cancelLabel ?? 'Annuleren'}</button>
          <button type="button" className={request.danger ? 'btn primary danger-fill' : 'btn primary'} autoFocus onClick={() => close(true)}>
            {request.confirmLabel}
          </button>
        </footer>
      </div>
    </div>
  );
}
