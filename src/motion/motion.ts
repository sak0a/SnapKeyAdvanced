import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** Set on `<html>` by useAppearance from the system preference and the app setting. */
export const motionReduced = () => document.documentElement.dataset.motion === 'reduced';

const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
const SPRING = 'cubic-bezier(0.3, 1.35, 0.6, 1)';

/** A copy without anything that could clash with the real tree. */
function copyOf(node: HTMLElement): HTMLElement {
  const copy = node.cloneNode(true) as HTMLElement;
  for (const el of [copy, ...copy.querySelectorAll('[id]')]) el.removeAttribute('id');
  // A copied radio with the same name would steal the selection from the real one.
  for (const input of copy.querySelectorAll('input')) input.removeAttribute('name');
  return copy;
}

/**
 * Plays an exit on a dead copy of an element that React has removed. The copy is inert and
 * hidden from assistive technology, so the real tree never waits for an animation.
 */
function playExit(copy: HTMLElement, rect: DOMRect, transform: string): void {
  const ghost = document.createElement('div');
  ghost.className = 'ghost';
  ghost.inert = true;
  ghost.ariaHidden = 'true';
  Object.assign(ghost.style, {
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
  });
  ghost.append(copy);
  document.body.append(ghost);
  const frames = [
    { opacity: 1, transform: 'none' },
    { opacity: 0, transform },
  ];
  void ghost
    .animate(frames, { duration: 160, easing: 'ease-in', fill: 'forwards' })
    .finished.finally(() => ghost.remove());
}

/** Fades the element away towards `transform` when its component unmounts. */
export function useExit(ref: RefObject<HTMLElement | null>, transform: string): void {
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    return () => {
      if (motionReduced()) return;
      const rect = node.getBoundingClientRect();
      const copy = copyOf(node);
      queueMicrotask(() => {
        // Still there: React only re-ran the effect.
        if (!node.isConnected && rect.width > 0) playExit(copy, rect, transform);
      });
    };
  }, [ref, transform]);
}

interface Box {
  node: HTMLElement;
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Animates a list whose items carry `data-flip="<id>"`: new items grow in, removed ones fade
 * out and the rest slide to their new place.
 */
export function useListMotion<T extends HTMLElement>(): RefObject<T | null> {
  const list = useRef<T>(null);
  const before = useRef<Map<string, Box> | null>(null);

  useLayoutEffect(() => {
    const root = list.current;
    if (!root) {
      before.current = null;
      return;
    }
    const now = new Map<string, Box>();
    for (const node of root.querySelectorAll<HTMLElement>(':scope > [data-flip]'))
      now.set(node.dataset.flip as string, {
        node,
        left: node.offsetLeft,
        top: node.offsetTop,
        width: node.offsetWidth,
        height: node.offsetHeight,
      });
    const old = before.current;
    before.current = now;
    if (!old || motionReduced()) return;

    for (const [id, box] of now) {
      const was = old.get(id);
      if (!was) {
        box.node.animate(
          [
            { opacity: 0, transform: 'translateY(8px) scale(0.96)' },
            { opacity: 1, transform: 'none' },
          ],
          { duration: 260, easing: SPRING },
        );
      } else if (was.left !== box.left || was.top !== box.top) {
        const move = `translate(${was.left - box.left}px, ${was.top - box.top}px)`;
        box.node.animate([{ transform: move }, { transform: 'none' }], {
          duration: 240,
          easing: EASE,
        });
      }
    }
    const origin = root.getBoundingClientRect();
    for (const [id, box] of old) {
      if (now.has(id) || box.node.isConnected) continue;
      const rect = new DOMRect(
        origin.left + box.left - root.offsetLeft,
        origin.top + box.top - root.offsetTop,
        box.width,
        box.height,
      );
      playExit(copyOf(box.node), rect, 'scale(0.94)');
    }
  });
  return list;
}

/**
 * Keeps a marker element on top of the active child of `container`, so it slides instead of
 * jumping. Position and size are written as CSS variables.
 */
export function useSlidingMarker(
  container: RefObject<HTMLElement | null>,
  activeSelector: string,
  value: string,
): void {
  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const place = () => {
      const el = root.querySelector<HTMLElement>(activeSelector);
      if (!el) return;
      root.style.setProperty('--mx', `${el.offsetLeft}px`);
      root.style.setProperty('--my', `${el.offsetTop}px`);
      root.style.setProperty('--mw', `${el.offsetWidth}px`);
      root.style.setProperty('--mh', `${el.offsetHeight}px`);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(root);
    return () => observer.disconnect();
  }, [container, activeSelector, value]);
}

/** A number that counts to its new value. */
export function useTicker(value: number, duration = 500): number {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    if (start === value) return;
    const t0 = performance.now();
    const span = motionReduced() ? 0 : duration;
    let frame = requestAnimationFrame(function step(t) {
      const p = span === 0 ? 1 : Math.min(1, Math.max(0, (t - t0) / span));
      from.current = Math.round(start + (value - start) * (1 - (1 - p) ** 3));
      setShown(from.current);
      if (p < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);
  return shown;
}
