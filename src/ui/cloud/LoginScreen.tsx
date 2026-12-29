import { useState, type FormEvent } from 'react';
import { KeyRound, LogIn, ShieldCheck } from 'lucide-react';
import { ApiError, authApi, type AuthState } from '../../persistence/cloud';

/**
 * Inlogscherm van de online versie (fase 9): inloggen, eerste installatie met de installatiecode,
 * en wachtwoord herstellen met een herstelcode (of als laatste redmiddel de installatiecode).
 */
type Mode = 'login' | 'setup' | 'recover' | 'codes';

function downloadCodes(codes: string[], email: string) {
  const text = `Interior Studio – herstelcodes\nAccount: ${email}\nAangemaakt: ${new Date().toLocaleString('nl-NL')}\n\nElke code werkt één keer om je wachtwoord opnieuw in te stellen.\nBewaar dit bestand op een veilige plek (bijvoorbeeld in je wachtwoordmanager).\n\n${codes.join('\n')}\n`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = 'Interior Studio herstelcodes.txt';
  a.click();
}

export function RecoveryCodes({ codes, email, onDone, doneLabel = 'Ik heb de codes bewaard' }: { codes: string[]; email: string; onDone: () => void; doneLabel?: string }) {
  const [saved, setSaved] = useState(false);
  return (
    <div className="login-codes" data-testid="recovery-codes">
      <p>Dit zijn je <strong>herstelcodes</strong>. Ben je je wachtwoord kwijt, dan stel je met één van deze codes een nieuw wachtwoord in. Elke code werkt één keer. Ze worden maar één keer getoond.</p>
      <ol>
        {codes.map((c) => (
          <li key={c}>
            <code>{c}</code>
          </li>
        ))}
      </ol>
      <div className="mb-row">
        <button type="button" className="btn" onClick={() => downloadCodes(codes, email)}>
          Downloaden als tekstbestand
        </button>
        <button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(codes.join('\n'))}>
          Kopiëren
        </button>
      </div>
      <label className="check">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> Ik heb de codes op een veilige plek bewaard
      </label>
      <button type="button" className="btn primary wide" disabled={!saved} onClick={onDone} data-testid="codes-done">
        {doneLabel}
      </button>
    </div>
  );
}

export function LoginForm({ state, onLoggedIn, compact = false }: { state: AuthState; onLoggedIn: () => void; compact?: boolean }) {
  const [mode, setMode] = useState<Mode>(state.setupNeeded ? 'setup' : 'login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [token, setToken] = useState('');
  const [code, setCode] = useState('');
  const [useToken, setUseToken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [codes, setCodes] = useState<string[]>([]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if ((mode === 'setup' || mode === 'recover') && password !== password2) return setError('De twee wachtwoorden zijn niet gelijk.');
    setBusy(true);
    try {
      if (mode === 'login') {
        await authApi.login(email, password);
        onLoggedIn();
      } else if (mode === 'setup') {
        const r = await authApi.setup(token.trim(), email, password);
        setCodes(r.recoveryCodes);
        setMode('codes');
      } else if (mode === 'recover') {
        const r = await authApi.recover(email, code, password, useToken ? token.trim() : undefined);
        setInfo(useToken ? 'Nieuw wachtwoord ingesteld.' : `Nieuw wachtwoord ingesteld. Je hebt nog ${r.remainingCodes} herstelcode(s).`);
        onLoggedIn();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Er ging iets mis. Probeer het opnieuw.');
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'codes') return <RecoveryCodes codes={codes} email={email} onDone={onLoggedIn} doneLabel="Verder naar Interior Studio" />;

  return (
    <form className="login-form" onSubmit={(e) => void submit(e)} data-testid={`login-${mode}`}>
      {!compact && (
        <h2>
          {mode === 'login' ? 'Inloggen' : mode === 'setup' ? 'Je account aanmaken' : 'Wachtwoord herstellen'}
        </h2>
      )}
      {mode === 'setup' && (
        <>
          <p className="muted small">Eenmalig: maak het account aan waarmee alleen jij Interior Studio kunt gebruiken. De installatiecode staat bij de variabelen van je server (SETUP_TOKEN).</p>
          <label>
            Installatiecode
            <input className="input text" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" required data-testid="setup-token" />
          </label>
        </>
      )}
      <label>
        E-mailadres
        <input className="input text" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required data-testid="login-email" />
      </label>
      {mode === 'recover' && !useToken && (
        <label>
          Herstelcode
          <input className="input text" value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX-XXXX" autoComplete="off" required data-testid="recover-code" />
        </label>
      )}
      {mode === 'recover' && useToken && (
        <label>
          Installatiecode (SETUP_TOKEN)
          <input className="input text" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" required />
        </label>
      )}
      <label>
        {mode === 'login' ? 'Wachtwoord' : 'Nieuw wachtwoord (minimaal 12 tekens)'}
        <input className="input text" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={mode === 'login' ? undefined : 12} required data-testid="login-password" />
      </label>
      {mode !== 'login' && (
        <label>
          Herhaal het wachtwoord
          <input className="input text" type="password" value={password2} onChange={(e) => setPassword2(e.target.value)} autoComplete="new-password" required data-testid="login-password2" />
        </label>
      )}
      {error && (
        <p className="warn-note small" role="alert">
          {error}
        </p>
      )}
      {info && <p className="small">{info}</p>}
      <button type="submit" className="btn primary wide" disabled={busy} data-testid="login-submit">
        {mode === 'login' ? <LogIn size={14} /> : mode === 'setup' ? <ShieldCheck size={14} /> : <KeyRound size={14} />}{' '}
        {busy ? 'Even geduld…' : mode === 'login' ? 'Inloggen' : mode === 'setup' ? 'Account aanmaken' : 'Nieuw wachtwoord instellen'}
      </button>
      {mode === 'login' && (
        <button type="button" className="link-btn" onClick={() => setMode('recover')}>
          Wachtwoord vergeten?
        </button>
      )}
      {mode === 'recover' && (
        <>
          <button type="button" className="link-btn" onClick={() => setUseToken(!useToken)}>
            {useToken ? 'Toch een herstelcode gebruiken' : 'Geen herstelcodes meer? Gebruik de installatiecode'}
          </button>
          <button type="button" className="link-btn" onClick={() => setMode('login')}>
            Terug naar inloggen
          </button>
        </>
      )}
    </form>
  );
}

export function LoginScreen({ state, onLoggedIn }: { state: AuthState; onLoggedIn: () => void }) {
  return (
    <div className="login-screen">
      <div className="login-card">
        <div className="login-brand">
          <span className="login-logo" aria-hidden="true" />
          <div>
            <h1>Interior Studio</h1>
            <p className="muted small">Je persoonlijke interieurontwerp-studio</p>
          </div>
        </div>
        <LoginForm state={state} onLoggedIn={onLoggedIn} />
        <p className="muted small login-foot">Beveiligde verbinding · alleen toegankelijk met jouw account</p>
      </div>
    </div>
  );
}
