import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { createBackend } from './backend';
import { forgiveSlips } from './motion/forgiveSlips';
import { createAppStore, setAppStore } from './state/store';
import './styles/base.css';
import './styles/shell.css';
import './styles/controls.css';
import './styles/board.css';
import './styles/views.css';

const store = createAppStore(await createBackend());
setAppStore(store);
// The shell opens the window with e.g. `#engine` to start on that view.
store.getState().navigate(location.hash.slice(1));

forgiveSlips();

const root = document.documentElement.dataset;
void store
  .getState()
  // Only the first window after the config was created has no fragment.
  .init(location.hash === '')
  .then(() => {
    // Lets the keyboard light up once; later views start at rest.
    root.intro = '';
    setTimeout(() => delete root.intro, 1200);
  });

// Do not lose the last edit when the window is hidden or closed within the save delay.
const flush = () => void store.getState().flush();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flush();
});
window.addEventListener('pagehide', flush);
window.addEventListener('beforeunload', flush);

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
