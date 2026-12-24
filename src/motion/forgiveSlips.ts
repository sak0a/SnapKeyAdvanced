/** A press that moves less than this is a click, never a drag. */
export const SLIP_PX = 10;

const CONTROL = 'button, label, [role="option"]';

/**
 * Browsers drop a click when the button is pressed on one element and released on another. A
 * hand slips a few pixels, and a press can also move the layout (leaving a text field saves
 * it), so a click near an edge would do nothing. This delivers those clicks to the control
 * that was pressed. Moving further away still cancels, as usual.
 */
export function forgiveSlips(): void {
  let press: { control: HTMLElement; id: number; x: number; y: number } | null = null;

  const on = <K extends keyof WindowEventMap>(type: K, listener: (e: WindowEventMap[K]) => void) =>
    window.addEventListener(type, listener, { capture: true, passive: true });

  on('pointerdown', (e) => {
    press = null;
    if (!e.isPrimary || e.button !== 0 || !(e.target instanceof Element)) return;
    const control = e.target.closest<HTMLElement>(CONTROL);
    // Keys on the test bench act on press and release themselves.
    if (control && !control.closest('[data-live]'))
      press = { control, id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  on('pointermove', (e) => {
    if (press?.id === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLIP_PX)
      press = null;
  });
  on('pointercancel', () => (press = null));
  on('click', (e) => {
    if (press && e.composedPath().includes(press.control)) press = null;
  });
  on('pointerup', () => {
    const slipped = press;
    if (!slipped) return;
    // The browser sends its own click, if any, before this runs.
    setTimeout(() => {
      if (press !== slipped) return;
      press = null;
      slipped.control.click();
    });
  });
}
