import { useState } from 'react';
import { create } from 'zustand';
import { ShieldCheck } from 'lucide-react';
import { Dialog } from '../Dialog';
import { providerLabel, type AiProvider } from '../../integrations/aiClient';
import { useAiSettings } from '../../integrations/aiSettings';

/**
 * Toestemming vóór elke externe AI-opdracht: welke dienst, welke gegevens en (indien bekend)
 * de kosten. Zonder "ja" wordt er niets verstuurd.
 */
interface Ask {
  provider: AiProvider;
  title: string;
  data: string[];
  cost?: string | null;
  resolve: (ok: boolean) => void;
}

const useConsent = create<{ ask: Ask | null; set: (a: Ask | null) => void }>((set) => ({ ask: null, set: (ask) => set({ ask }) }));

export function askConsent(a: Omit<Ask, 'resolve'>): Promise<boolean> {
  if (useAiSettings.getState().consent[a.provider] === 'always') return Promise.resolve(true);
  return new Promise((resolve) => useConsent.getState().set({ ...a, resolve }));
}

export function ConsentDialog() {
  const ask = useConsent((s) => s.ask);
  const [remember, setRemember] = useState(false);
  if (!ask) return null;
  const done = (ok: boolean) => {
    if (ok && remember) {
      const s = useAiSettings.getState();
      s.set({ consent: { ...s.consent, [ask.provider]: 'always' } });
    }
    setRemember(false);
    useConsent.getState().set(null);
    ask.resolve(ok);
  };
  return (
    <Dialog
      title={`Gegevens versturen naar ${providerLabel(ask.provider)}?`}
      onClose={() => done(false)}
      footer={
        <>
          <span className="spacer" />
          <button type="button" className="btn" onClick={() => done(false)}>
            Niet versturen
          </button>
          <button type="button" className="btn primary" onClick={() => done(true)} data-testid="consent-ok">
            <ShieldCheck size={13} /> Versturen
          </button>
        </>
      }
    >
      <div className="consent">
        <p>
          <strong>{ask.title}</strong> gebruikt {providerLabel(ask.provider)}, een externe dienst. Daarvoor gaat het volgende naar {providerLabel(ask.provider)}:
        </p>
        <ul>
          {ask.data.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
        <p className="muted small">
          {ask.cost ? `Geschatte kosten: ${ask.cost}. ` : 'De kosten worden berekend door de dienst op je eigen account. '}
          Je API-sleutel blijft op je eigen computer. Wat {providerLabel(ask.provider)} met de gegevens doet, staat in hun voorwaarden.
        </p>
        <label className="check">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Niet meer vragen voor {providerLabel(ask.provider)} (aan te passen in AI-instellingen)
        </label>
      </div>
    </Dialog>
  );
}
