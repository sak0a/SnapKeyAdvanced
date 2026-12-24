import { useEffect, useState, type MouseEvent } from 'react';
import type { WindowControls as Frame } from '../backend/types';
import { useApp } from '../state/store';

const CLOSE = 'M1 1L10 10M10 1L1 10';
const MINIMIZE = 'M1 5.5H10';
const MAXIMIZE = 'M3 1H8A2 2 0 0 1 10 3V8A2 2 0 0 1 8 10H3A2 2 0 0 1 1 8V3A2 2 0 0 1 3 1Z';
const RESTORE =
  'M2.6 3.5H5.9A1.6 1.6 0 0 1 7.5 5.1V8.4A1.6 1.6 0 0 1 5.9 10H2.6A1.6 1.6 0 0 1 1 8.4V5.1A1.6 1.6 0 0 1 2.6 3.5ZM4 1H8A2 2 0 0 1 10 3V7';

/** Minimize, maximize and close for the window without a native title bar. */
export function WindowControls() {
  const frame = useApp((s) => s.backend.window);
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!frame) return;
    const watching = frame.watchMaximized(setMaximized);
    return () => void watching.then((stop) => stop());
  }, [frame]);

  if (!frame) return null;
  return (
    <div className="window-controls" role="group" aria-label="Window">
      <Control label="Minimize window" path={MINIMIZE} onClick={() => void frame.minimize()} />
      <Control
        label={maximized ? 'Restore window' : 'Maximize window'}
        path={maximized ? RESTORE : MAXIMIZE}
        onClick={() => void frame.toggleMaximize()}
      />
      <Control label="Close window" path={CLOSE} onClick={() => void frame.close()} />
    </div>
  );
}

function Control(p: { label: string; path: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={p.label} onClick={p.onClick}>
      <svg viewBox="0 0 11 11" aria-hidden>
        <path d={p.path} />
      </svg>
    </button>
  );
}

/** Moves the window with a press, or maximizes it with a double press, like a title bar does. */
export function dragWindow(event: MouseEvent, frame: Frame): void {
  if (event.button !== 0) return;
  event.preventDefault();
  void (event.detail === 2 ? frame.toggleMaximize() : frame.startDragging());
}

/** An open dialog makes the title bar inert; these find what a press on its backdrop meant. */
export const inStrip = (event: MouseEvent): boolean =>
  event.clientY < (document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0);

export const controlAt = (event: MouseEvent): HTMLElement | undefined =>
  [...document.querySelectorAll<HTMLElement>('.window-controls button')].find((el) => {
    const r = el.getBoundingClientRect();
    return (
      event.clientX >= r.left &&
      event.clientX < r.right &&
      event.clientY >= r.top &&
      event.clientY < r.bottom
    );
  });
