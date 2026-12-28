import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/600.css';
import './styles/base.css';
import './styles.css';
import './styles/screens.css';
import './desktop.css';
import './nova/nova.css';
import './styles/hud.css';
import './nova/mono.css';
import { registerSW } from 'virtual:pwa-register';
import { App } from './App';
import { load } from './store';
import { startSync } from './sync';
import { applyTheme } from './theme';

applyTheme(); // before the first paint, so there's no flash
import { refreshRecurring } from './store';
import { autoBackup, backupNow, handleRedirect } from './drive';

registerSW({ immediate: true });
const after = handleRedirect(); // back from Google sign-in?
load().then(() => {
  refreshRecurring();
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refreshRecurring());
  startSync();
  if (after === 'backup') backupNow();
  else autoBackup();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') autoBackup();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
