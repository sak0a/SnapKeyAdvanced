import { FolderOpen } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { errorMessage } from '../backend/types';
import { Button, Segmented, Switch } from '../components/ui';
import type { Layout, ReducedMotion, Settings, Theme } from '../domain/types';
import { useApp } from '../state/store';

export function SettingsView() {
  const settings = useApp((s) => s.config.settings);
  const tray = useApp((s) => s.appInfo?.capabilities.tray ?? false);
  const configPath = useApp((s) => s.appInfo?.configPath);
  const backend = useApp((s) => s.backend);
  const mutate = useApp((s) => s.mutate);
  const setProblem = useApp((s) => s.setProblem);

  const update = (label: string, change: Partial<Settings>) =>
    void mutate(label, (c) => ({ ...c, settings: { ...c.settings, ...change } }));

  const toggle = (
    field: 'closeToTray' | 'startMinimized' | 'diagnosticsEnabled',
    title: string,
    text: string,
    disabled = false,
  ) => (
    <Row title={title} text={disabled ? 'Not available on this system.' : text}>
      {(labelId, textId) => (
        <Switch
          labelledBy={labelId}
          describedBy={textId}
          checked={settings[field]}
          disabled={disabled}
          onChange={(on) => update(`${title}: ${on ? 'on' : 'off'}`, { [field]: on })}
        />
      )}
    </Row>
  );

  return (
    <div className="view">
      <section aria-labelledby="look-title">
        <h2 id="look-title">Appearance</h2>
        <div className="card">
          <Row title="Theme" text="System follows your Windows setting.">
            {() => (
              <Segmented<Theme>
                legend="Theme"
                value={settings.theme}
                options={[
                  { value: 'system', label: 'System' },
                  { value: 'dark', label: 'Dark' },
                  { value: 'light', label: 'Light' },
                ]}
                onChange={(theme) => update(`Theme: ${theme}`, { theme })}
              />
            )}
          </Row>
          <Row
            title="Keyboard layout"
            text="Changes the letters shown on keys. Bindings stay on the same physical keys."
          >
            {() => (
              <Segmented<Layout>
                legend="Keyboard layout"
                value={settings.layout}
                options={[
                  { value: 'qwerty', label: 'QWERTY' },
                  { value: 'qwertz', label: 'QWERTZ' },
                  { value: 'azerty', label: 'AZERTY' },
                ]}
                onChange={(layout) => update(`Layout: ${layout.toUpperCase()}`, { layout })}
              />
            )}
          </Row>
          <Row title="Reduce motion" text="Turns off transitions.">
            {() => (
              <Segmented<ReducedMotion>
                legend="Reduce motion"
                value={settings.reducedMotion}
                options={[
                  { value: 'system', label: 'System' },
                  { value: 'on', label: 'On' },
                  { value: 'off', label: 'Off' },
                ]}
                onChange={(reducedMotion) =>
                  update(`Reduce motion: ${reducedMotion}`, { reducedMotion })
                }
              />
            )}
          </Row>
        </div>
      </section>

      <section aria-labelledby="window-title">
        <h2 id="window-title">Window</h2>
        <div className="card">
          {toggle(
            'closeToTray',
            'Keep running when closed',
            'Closing the window leaves SnapKey in the notification area.',
            !tray,
          )}
          {toggle(
            'startMinimized',
            'Start minimized',
            'Opens in the notification area instead of showing the window.',
            !tray,
          )}
        </div>
      </section>

      <section aria-labelledby="data-title">
        <h2 id="data-title">Data</h2>
        <div className="card">
          {toggle(
            'diagnosticsEnabled',
            'Timing diagnostics',
            'Measures how long remapping takes and shows it under Remapping. The numbers stay in memory. What you type is never recorded.',
          )}
          <Row title="Configuration file" text={<span className="path">{configPath}</span>}>
            {() => (
              <Button
                icon={FolderOpen}
                onClick={() =>
                  void backend
                    .openConfigFolder()
                    .catch((e) => setProblem(`The folder could not be opened. ${errorMessage(e)}`))
                }
              >
                Open folder
              </Button>
            )}
          </Row>
        </div>
      </section>
    </div>
  );
}

function Row(p: {
  title: string;
  text: ReactNode;
  children: (labelId: string, textId: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="setting">
      <div>
        <h3 id={`${id}-l`}>{p.title}</h3>
        <p id={`${id}-t`}>{p.text}</p>
      </div>
      {p.children(`${id}-l`, `${id}-t`)}
    </div>
  );
}
