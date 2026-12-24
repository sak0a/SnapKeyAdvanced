import { useMemo } from 'react';
import { resolveLayout, type BoardLayout } from '../domain/keyboard';
import { useApp } from '../state/store';

/** The layout the UI draws: the manual choice or the detected one. */
export function useLayout(): BoardLayout {
  const setting = useApp((s) => s.config.settings.layout);
  const detected = useApp((s) => s.detected);
  return useMemo(() => resolveLayout(setting, detected), [setting, detected]);
}
