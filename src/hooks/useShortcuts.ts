import { useEffect } from 'react';
import { codeOfLetter, resolveLayout } from '../domain/keyboard';
import { getAppStore } from '../state/store';

/**
 * Global shortcuts: undo, redo and the command palette. Text fields keep their own undo;
 * dialogs and key capture are left alone.
 */
export function useShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.defaultPrevented) return;
      const target = event.target as HTMLElement;
      if (target.closest('dialog')) return;
      const { undo, redo, setPaletteOpen, config, detected } = getAppStore().getState();
      // Follow the printed letter: Y and Z trade places on QWERTZ, W and Z on AZERTY.
      const layout = resolveLayout(config.settings.layout, detected);
      const pressed = (letter: string) => event.code === codeOfLetter(letter, layout);
      const inText = target.closest('input:not([type=radio], [type=checkbox]), textarea') !== null;
      if (pressed('K') && !event.shiftKey) setPaletteOpen(true);
      else if (inText) return;
      else if (pressed('Z')) (event.shiftKey ? redo : undo)();
      else if (pressed('Y') && !event.shiftKey) redo();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
