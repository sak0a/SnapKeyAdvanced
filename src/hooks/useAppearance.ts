import { useLayoutEffect } from 'react';
import { useApp } from '../state/store';

/** Mirrors theme and motion settings to `<html>`, where the CSS picks them up. */
export function useAppearance(): void {
  const theme = useApp((s) => s.config.settings.theme);
  const motion = useApp((s) => s.config.settings.reducedMotion);

  useLayoutEffect(() => {
    const light = matchMedia('(prefers-color-scheme: light)');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => {
      const root = document.documentElement.dataset;
      root.theme = theme === 'system' ? (light.matches ? 'light' : 'dark') : theme;
      root.motion = motion === 'on' || (motion === 'system' && reduce.matches) ? 'reduced' : 'full';
    };
    apply();
    light.addEventListener('change', apply);
    reduce.addEventListener('change', apply);
    return () => {
      light.removeEventListener('change', apply);
      reduce.removeEventListener('change', apply);
    };
  }, [theme, motion]);
}
