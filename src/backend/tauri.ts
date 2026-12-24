import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { EngineStatus } from '../domain/types';
import type { Backend } from './types';

const frame = getCurrentWindow();

export const tauriBackend: Backend = {
  kind: 'tauri',
  window: {
    minimize: () => frame.minimize(),
    toggleMaximize: () => frame.toggleMaximize(),
    close: () => frame.close(),
    startDragging: () => frame.startDragging(),
    async watchMaximized(listener) {
      const report = async () => listener(await frame.isMaximized());
      const stop = await frame.onResized(() => void report());
      await report();
      return stop;
    },
  },
  getAppInfo: () => invoke('get_app_info'),
  loadConfig: () => invoke('load_config'),
  saveConfig: (config) => invoke('save_config', { config }),
  resetConfig: () => invoke('reset_config'),
  parseConfigText: (text, layout) => invoke('parse_config_text', { text, layout }),
  importConfigFromFile: (layout) => invoke('import_config_from_file', { layout }),
  exportConfigToFile: (config) => invoke('export_config_to_file', { config }),
  simulate: (profile, events) => invoke('simulate', { profile, events }),
  engineStatus: () => invoke('engine_status'),
  // `consent: true` is sent only from the confirm buttons of the consent dialogs.
  engineStart: () => invoke('engine_start', { consent: true }),
  engineStop: () => invoke('engine_stop'),
  listProhibitionAdvisories: () => invoke('list_prohibition_advisories'),
  systemRemapStatus: () => invoke('system_remap_status'),
  systemRemapApply: (bindings) => invoke('system_remap_apply', { bindings, consent: true }),
  systemRemapClear: () => invoke('system_remap_clear', { consent: true }),
  openConfigFolder: () => invoke('open_config_folder'),
  detectKeyboardLayout: () => invoke('detect_keyboard_layout'),
  onEngineStatus: (listener) =>
    listen<EngineStatus>('engine://status', (event) => listener(event.payload)),
  onNavigate: (listener) => listen<string>('app://navigate', (event) => listener(event.payload)),
};
