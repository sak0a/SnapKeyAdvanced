import type { Backend } from './types';

/** The mock is a separate chunk and is never loaded inside the desktop app. */
export async function createBackend(): Promise<Backend> {
  if ('__TAURI_INTERNALS__' in window) return (await import('./tauri')).tauriBackend;
  return (await import('./mock')).createMockBackend();
}

export type { Backend } from './types';
