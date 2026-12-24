import { useState } from 'react';
import { errorMessage } from '../backend/types';
import type { ImportResult, Layout } from '../domain/types';
import { useLayout } from '../hooks/useLayout';
import { useApp } from '../state/store';
import { MigrationDetails } from './MigrationDetails';
import { Dialog } from './Dialog';
import { Button, ErrorList, Notice, Segmented } from './ui';

interface Props {
  /** Result of the file dialog, or null to start with the paste step. */
  initial: ImportResult | null;
  onClose: () => void;
}

/** Paste (optional) → check → review → apply. Nothing changes before "Apply". */
export function ImportDialog({ initial, onClose }: Props) {
  const backend = useApp((s) => s.backend);
  const mutate = useApp((s) => s.mutate);
  const live = useApp((s) => s.engine?.state === 'running');
  const { family } = useLayout();
  const [result, setResult] = useState(initial);
  const [text, setText] = useState('');
  const [layout, setLayout] = useState<Layout>(family);

  const check = async () => {
    try {
      setResult(await backend.parseConfigText(text, layout));
    } catch (e) {
      setResult({
        ok: false,
        errors: [{ path: '', code: 'failed', message: errorMessage(e) }],
      });
    }
  };

  const apply = () => {
    if (!result?.ok) return;
    const applied = mutate('Import configuration', () => result.config);
    if (applied.ok) onClose();
    else setResult(applied);
  };

  if (result?.ok) {
    const { config, migration } = result;
    return (
      <Dialog
        title="Review import"
        size="wide"
        onClose={onClose}
        footer={
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" onClick={apply}>
              Apply import
            </Button>
          </>
        }
      >
        <Notice tone="warning">
          Applying replaces all current profiles and settings. You can undo it until you close the
          app.{live && ' Remapping is on, so the imported remaps work right away.'}
        </Notice>
        {migration && (
          <p>
            This is a version {migration.fromVersion} file. It was converted to the current format.
          </p>
        )}
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Profile</th>
              <th scope="col">Remaps</th>
              <th scope="col">Groups</th>
            </tr>
          </thead>
          <tbody>
            {config.profiles.map((p) => (
              <tr key={p.id}>
                <td>{p.name}</td>
                <td>{p.bindings.length}</td>
                <td>{p.groups.map((g) => g.name).join(', ') || 'None'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {migration && <MigrationDetails report={migration} />}
      </Dialog>
    );
  }

  const fromFile = initial !== null;
  return (
    <Dialog
      title={fromFile ? 'This file cannot be imported' : 'Paste a configuration'}
      size="wide"
      onClose={onClose}
      footer={
        fromFile ? (
          <Button onClick={onClose}>Close</Button>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" disabled={text.trim() === ''} onClick={() => void check()}>
              Check
            </Button>
          </>
        )
      }
    >
      {!fromFile && (
        <>
          <label className="stack">
            <span className="field-label">Configuration JSON</span>
            <textarea
              className="input code"
              rows={9}
              spellCheck={false}
              autoFocus
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setResult(null);
              }}
            />
          </label>
          <div className="stack">
            <span className="field-label">Keyboard layout of version 3 files</span>
            <Segmented<Layout>
              legend="Keyboard layout of version 3 files"
              value={layout}
              options={[
                { value: 'qwerty', label: 'QWERTY' },
                { value: 'qwertz', label: 'QWERTZ' },
                { value: 'azerty', label: 'AZERTY' },
              ]}
              onChange={setLayout}
            />
          </div>
        </>
      )}
      {result && !result.ok && (
        <div role="alert">
          <h3>{result.errors.length === 1 ? '1 problem' : `${result.errors.length} problems`}</h3>
          <ErrorList errors={result.errors} />
        </div>
      )}
    </Dialog>
  );
}
