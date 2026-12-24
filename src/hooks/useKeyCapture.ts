import { useEffect, useEffectEvent } from 'react';
import { isSupportedCode } from '../domain/keyboard';
import type { KeyCode } from '../domain/types';

/** AltGr reports a synthetic left Ctrl first; wait this long for the real key. */
const ALTGR_WAIT_MS = 40;

/**
 * "Press a key" mode: while `active`, the next physical key is reported by position and
 * swallowed. Only `event.code` is read. Escape or losing focus cancels.
 */
export function useKeyCapture(
  active: boolean,
  onKey: (code: KeyCode) => void,
  onCancel: () => void,
): void {
  const report = useEffectEvent(onKey);
  const cancel = useEffectEvent(onCancel);

  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const swallow = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
    };
    const onDown = (event: KeyboardEvent) => {
      swallow(event);
      if (event.repeat) return;
      clearTimeout(timer);
      const { code } = event;
      if (code === 'Escape') cancel();
      else if (code === 'ControlLeft') timer = setTimeout(() => report(code), ALTGR_WAIT_MS);
      else if (isSupportedCode(code)) report(code);
    };
    const onBlur = () => cancel();
    window.addEventListener('keydown', onDown, true);
    window.addEventListener('keyup', swallow, true);
    window.addEventListener('blur', onBlur);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onDown, true);
      window.removeEventListener('keyup', swallow, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [active]);
}
