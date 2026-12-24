import { Copy } from 'lucide-react';
import { Button } from '../components/ui';
import { useApp } from '../state/store';

const REPOSITORY = 'https://github.com/sak0a/SnapKeyAdvanced';
const PLATFORMS = { windows: 'Windows', linux: 'Linux', macos: 'macOS' };

export function AboutView() {
  const info = useApp((s) => s.appInfo);
  const announce = useApp((s) => s.announce);
  if (!info) return null;
  const copy = () =>
    navigator.clipboard.writeText(REPOSITORY).then(
      () => announce('Link copied'),
      () => announce('Copying is blocked. Select the link text instead.'),
    );
  return (
    <div className="view">
      <section className="card about">
        <img src="/appicon.png" alt="" width={64} height={64} />
        <div>
          <h2>{info.name}</h2>
          <p className="muted">
            Version {info.version} for {PLATFORMS[info.platform]}
          </p>
        </div>
      </section>
      <section aria-labelledby="privacy-title">
        <h2 id="privacy-title">Privacy</h2>
        <div className="card">
          <ul className="plain-list">
            <li>No network access, no telemetry and no account.</li>
            <li>What you type is never stored or logged.</li>
            <li>
              The test bench reads keys only after you start a test, and only in its own window.
            </li>
            <li>Test history and timing counters stay in memory and are gone when you quit.</li>
            <li>Your configuration is saved only on this computer.</li>
          </ul>
        </div>
      </section>
      <section aria-labelledby="details-title">
        <h2 id="details-title">Details</h2>
        <dl className="card details">
          <dt>Configuration file</dt>
          <dd className="path">{info.configPath}</dd>
          <dt>Source code</dt>
          <dd>
            <span className="path">{REPOSITORY}</span>
            <Button icon={Copy} onClick={() => void copy()}>
              Copy link
            </Button>
          </dd>
        </dl>
      </section>
    </div>
  );
}
