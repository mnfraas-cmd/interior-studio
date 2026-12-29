import { useSessionStore } from './sessionStore';
import { LoginForm } from './LoginScreen';
import { saveCurrentProject } from '../../store/projectActions';
import { isCloud } from '../../persistence/cloud';

/** Sessie verlopen (online): opnieuw inloggen zonder de pagina te verlaten, daarna verder opslaan. */
export function ReloginOverlay() {
  const expired = useSessionStore((s) => s.expired);
  if (!expired || !isCloud()) return null;
  return (
    <div className="relogin-backdrop" role="dialog" aria-modal="true" aria-label="Opnieuw inloggen">
      <div className="login-card">
        <h2>Opnieuw inloggen</h2>
        <p className="muted small">Je sessie is verlopen. Log opnieuw in; je werk blijft staan en wordt daarna opgeslagen.</p>
        <LoginForm
          compact
          state={{ mode: 'cloud', version: '', setupNeeded: false, setupPossible: false, loggedIn: false, email: null }}
          onLoggedIn={() => {
            useSessionStore.getState().setExpired(false);
            void saveCurrentProject({ auto: true });
          }}
        />
      </div>
    </div>
  );
}
