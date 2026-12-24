import { errorMessage } from '../backend/types';
import { useApp } from '../state/store';

/** Opens the save dialog of the shell and reports the outcome. */
export function useExportConfig(): () => Promise<void> {
  const backend = useApp((s) => s.backend);
  const config = useApp((s) => s.config);
  const notify = useApp((s) => s.notify);
  const setProblem = useApp((s) => s.setProblem);
  return async () => {
    try {
      const path = await backend.exportConfigToFile(config);
      if (path) notify(`Exported to ${path}`);
    } catch (e) {
      setProblem(`Export failed. ${errorMessage(e)}`);
    }
  };
}
