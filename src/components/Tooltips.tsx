import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { activeProfile, groupOf, RESOLUTIONS } from '../domain/config';
import { keyName } from '../domain/keyboard';
import type { KeyCode } from '../domain/types';
import { useLayout } from '../hooks/useLayout';
import { useApp } from '../state/store';

const TIP_DELAY_MS = 400;
const KEY_DELAY_MS = 650;
const EDGE = 8;

/**
 * One floating layer for the whole app: shortcuts for controls with `data-tip` and a detail
 * card for keys on an editable board. It only repeats what labels already say, so it is
 * hidden from assistive technology and never takes the pointer.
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
      el instanceof Element
        ? el.closest<HTMLElement>('[data-tip], .board:not([data-live]) [data-code]')
        : null;
    const plan = (el: HTMLElement | null) => {
      hide();
      if (!el) return;
      timer = setTimeout(() => setTarget(el), el.dataset.code ? KEY_DELAY_MS : TIP_DELAY_MS);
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
    // A chosen key shows its details again after the click.
    const onUp = (e: PointerEvent) => {
      const el = find(e.target);
      if (el?.dataset.code) plan(el);
    };
    const passive = { capture: true, passive: true };
    document.addEventListener('pointerover', onOver);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', hide);
    document.addEventListener('keydown', hide, true);
    document.addEventListener('scroll', hide, passive);
    window.addEventListener('blur', hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('keydown', hide, true);
      document.removeEventListener('scroll', hide, passive);
      window.removeEventListener('blur', hide);
    };
  }, []);

  if (!target?.isConnected) return null;
  const { code, tip, tipKeys } = target.dataset;
  return (
    <Floating key={code ?? tip} target={target} above={code !== undefined}>
      {code ? (
        <KeyCard code={code} />
      ) : (
        <span className="tip">
          {tip}
          {tipKeys?.split('+').map((k) => (
            <kbd key={k}>{k}</kbd>
          ))}
        </span>
      )}
    </Floating>
  );
}

function Floating(p: { target: HTMLElement; above: boolean; children: React.ReactNode }) {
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
    const above = p.above ? up >= EDGE : down + h > innerHeight - EDGE;
    const left = Math.min(Math.max(EDGE, at.left + at.width / 2 - w / 2), innerWidth - w - EDGE);
    el.style.left = `${left}px`;
    el.style.top = `${above ? up : down}px`;
    el.style.transformOrigin = `${at.left + at.width / 2 - left}px ${above ? '100%' : '0'}`;
  }, [p.target, p.above]);
  return (
    <div ref={ref} className="floating" popover="manual" aria-hidden>
      {p.children}
    </div>
  );
}

function KeyCard({ code }: { code: KeyCode }) {
  const layout = useLayout();
  const profile = useApp((s) => activeProfile(s.config));
  const editingBindings = useApp((s) => s.view === 'bindings');
  const name = (k: KeyCode) => keyName(k, layout);
  const out = profile.bindings.filter((b) => b.from === code);
  const into = profile.bindings.filter((b) => b.to === code && b.enabled);
  const group = groupOf(profile.groups, code)?.group;
  return (
    <div className="key-card">
      <p className="key-card-head">
        <strong>{name(code)}</strong>
        <code>{code}</code>
      </p>
      <dl>
        <dt>Acts as</dt>
        <dd>
          {out.map((b) => `${name(b.to)}${b.enabled ? '' : ' (off)'}`).join(', ') || 'Itself'}
        </dd>
        {into.length > 0 && (
          <>
            <dt>Sent by</dt>
            <dd>{into.map((b) => name(b.from)).join(', ')}</dd>
          </>
        )}
        <dt>Group</dt>
        <dd>
          {group ? `${group.name}, ${RESOLUTIONS[group.resolution].label.toLowerCase()}` : 'None'}
        </dd>
      </dl>
      {editingBindings && <p className="key-card-hint">Drag onto another key to bind it</p>}
    </div>
  );
}
