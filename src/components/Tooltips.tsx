import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const TIP_DELAY_MS = 400;
const EDGE = 8;

/**
 * One floating layer for controls with `data-tip`. It only repeats what labels already say, so
 * it is hidden from assistive technology, and it never takes the pointer.
 */
export function Tooltips() {
  const [target, setTarget] = useState<HTMLElement | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hide = () => {
      clearTimeout(timer);
      setTarget(null);
    };
    const find = (el: EventTarget | null) =>
      el instanceof Element ? el.closest<HTMLElement>('[data-tip]') : null;
    const plan = (el: HTMLElement | null) => {
      hide();
      if (!el) return;
      timer = setTimeout(() => setTarget(el), TIP_DELAY_MS);
    };
    let last: HTMLElement | null = null;
    const onOver = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || e.buttons !== 0) return;
      const el = find(e.target);
      if (el !== last) plan(el);
      last = el;
    };
    const onFocus = (e: FocusEvent) => {
      const el = find(e.target);
      if (el?.matches(':focus-visible')) plan(el);
    };
    const passive = { capture: true, passive: true };
    document.addEventListener('pointerover', onOver);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', hide);
    document.addEventListener('keydown', hide, true);
    document.addEventListener('scroll', hide, passive);
    window.addEventListener('blur', hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('keydown', hide, true);
      document.removeEventListener('scroll', hide, passive);
      window.removeEventListener('blur', hide);
    };
  }, []);

  if (!target?.isConnected) return null;
  const { tip, tipKeys } = target.dataset;
  return (
    <Floating key={tip} target={target}>
      {tip}
      {tipKeys && <kbd>{tipKeys.replace('+', ' ')}</kbd>}
    </Floating>
  );
}

function Floating(p: { target: HTMLElement; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // The top layer keeps it above open dialogs.
    el.showPopover();
    const at = p.target.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = el;
    const up = at.top - h - EDGE;
    const down = at.bottom + EDGE;
    const above = down + h > innerHeight - EDGE;
    const left = Math.min(Math.max(EDGE, at.left + at.width / 2 - w / 2), innerWidth - w - EDGE);
    el.style.left = `${left}px`;
    el.style.top = `${above ? up : down}px`;
  }, [p.target]);
  return (
    <div ref={ref} className="floating" popover="manual" aria-hidden>
      {p.children}
    </div>
  );
}
