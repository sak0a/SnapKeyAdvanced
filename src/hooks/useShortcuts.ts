import { useEffect } from 'react';
import { getAppStore } from '../state/store';

/** Global undo/redo. Text fields keep their own; dialogs and key capture are left alone. */
export function useShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.defaultPrevented) return;
      const target = event.target as HTMLElement;
      if (target.closest('input:not([type=radio], [type=checkbox]), textarea, dialog')) return;
      const { undo, redo, config } = getAppStore().getState();
      // Follow the printed letter: Y and Z trade places on QWERTZ, W and Z on AZERTY.
      const { layout } = config.settings;
      const z = { qwerty: 'KeyZ', qwertz: 'KeyY', azerty: 'KeyW' }[layout];
      const y = { qwerty: 'KeyY', qwertz: 'KeyZ', azerty: 'KeyY' }[layout];
      if (event.code === z) (event.shiftKey ? redo : undo)();
      else if (event.code === y && !event.shiftKey) redo();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
