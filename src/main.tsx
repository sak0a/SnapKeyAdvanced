import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { createBackend } from './backend';
import { createAppStore, setAppStore } from './state/store';
import './styles/base.css';
import './styles/controls.css';
import './styles/board.css';
import './styles/views.css';

const store = createAppStore(await createBackend());
setAppStore(store);
void store.getState().init();

// Do not lose the last edit when the window is hidden or closed within the save delay.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void store.getState().flush();
});
window.addEventListener('pagehide', () => void store.getState().flush());

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
