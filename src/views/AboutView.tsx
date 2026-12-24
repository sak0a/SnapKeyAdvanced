import { Copy, HardDrive, Keyboard, MemoryStick, ScanEye, WifiOff } from 'lucide-react';
import { Button } from '../components/ui';
import { useApp } from '../state/store';

const REPOSITORY = 'https://github.com/sak0a/SnapKeyAdvanced';
const PLATFORMS = { windows: 'Windows', linux: 'Linux', macos: 'macOS' };

const FACTS = [
  { icon: WifiOff, title: 'Offline', text: 'No network access, no telemetry and no account.' },
  { icon: Keyboard, title: 'No typing log', text: 'What you type is never stored or logged.' },
  {
    icon: ScanEye,
    title: 'Tests are opt-in',
    text: 'The test bench reads keys only after you start a test, and only in its own window.',
  },
  {
    icon: MemoryStick,
    title: 'Gone when you quit',
    text: 'Test history and timing counters stay in memory.',
  },
  {
    icon: HardDrive,
    title: 'Stays here',
    text: 'Your configuration is saved only on this computer.',
  },
];

export function AboutView() {
  const info = useApp((s) => s.appInfo);
  const notify = useApp((s) => s.notify);
  if (!info) return null;
  const copy = () =>
    navigator.clipboard.writeText(REPOSITORY).then(
      () => notify('Link copied'),
      () => notify('Copying is blocked. Select the link text instead.'),
    );
  return (
    <div className="view">
      <section className="about">
        <img src="/appicon.png" alt="" width={76} height={76} />
        <div>
          <h2>{info.name}</h2>
          <p className="muted">
            Version {info.version} for {PLATFORMS[info.platform]}
          </p>
        </div>
      </section>
      <section aria-labelledby="privacy-title">
        <h2 id="privacy-title">Privacy</h2>
        <ul className="facts">
          {FACTS.map(({ icon: Icon, title, text }) => (
            <li key={title}>
              <Icon size={18} strokeWidth={1.75} aria-hidden />
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ul>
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
