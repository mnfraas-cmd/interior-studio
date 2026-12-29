import { StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import './styles/global.css';
import './styles/project.css';
import './styles/ai.css';
import './styles/cloud.css';
import { detectCloud, pullSettings, setCloudMode, setUnauthorizedHandler, syncSettings } from './persistence/cloud';
import { LoginScreen } from './ui/cloud/LoginScreen';
import { useSessionStore } from './ui/cloud/sessionStore';

/**
 * Opstarten. Draait de app vanaf de online server (fase 9), dan eerst inloggen en de
 * instellingen ophalen; daarna pas de app zelf laden. Lokaal (Mac, artifact) start de app direct.
 */
const root: Root = createRoot(document.getElementById('root')!);

async function startApp() {
  const { App } = await import('./App');
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

async function boot() {
  const state = await detectCloud();
  if (!state) return startApp();
  setCloudMode(true);
  useSessionStore.getState().setEmail(state.email);
  setUnauthorizedHandler(() => useSessionStore.getState().setExpired(true));
  if (!state.loggedIn) {
    root.render(<LoginScreen state={state} onLoggedIn={() => window.location.reload()} />);
    return;
  }
  await pullSettings();
  syncSettings();
  await startApp();
}

void boot();
