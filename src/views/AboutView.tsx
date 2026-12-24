import { CircleQuestionMark, Copy } from 'lucide-react';
import { Button } from '../components/ui';
import { useApp } from '../state/store';

const REPOSITORY = 'https://github.com/sak0a/SnapKeyAdvanced';
const PLATFORMS = { windows: 'Windows', linux: 'Linux', macos: 'macOS' };

const FACTS = [
  { title: 'Offline', text: 'No network access, no telemetry and no account.' },
  { title: 'No typing log', text: 'What you type is never stored or logged.' },
  {
    title: 'Tests are opt-in',
    text: 'The test bench reads keys only after you start a test, and only in its own window.',
  },
  {
    title: 'Gone when you quit',
    text: 'Test history and timing counters stay in memory.',
  },
  {
    title: 'Stays here',
    text: 'Your configuration is saved only on this computer.',
  },
];

export function AboutView() {
  const info = useApp((s) => s.appInfo);
  const notify = useApp((s) => s.notify);
  const setWelcomeOpen = useApp((s) => s.setWelcomeOpen);
  if (!info) return null;
  const copy = () =>
    navigator.clipboard.writeText(REPOSITORY).then(
      () => notify('Link copied'),
      () => notify('Copying is blocked. Select the link text instead.'),
    );
  return (
    <div className="view">
      <section className="about">
        <div>
          <h2>{info.name}</h2>
          <p className="muted">Keyboard remapping and diagnostics for {PLATFORMS[info.platform]}</p>
          <Button icon={CircleQuestionMark} onClick={() => setWelcomeOpen(true)}>
            How SnapKey works
          </Button>
        </div>
        <p className="version">
          <span className="sr-only">Version </span>
          {info.version}
        </p>
        <img src="/appicon.png" alt="" width={72} height={72} draggable={false} />
      </section>
      <section className="block" aria-labelledby="privacy-title">
        <h2 id="privacy-title">Privacy</h2>
        <ul className="block-body facts">
          {FACTS.map(({ title, text }) => (
            <li key={title}>
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ul>
      </section>
      <section className="block" aria-labelledby="details-title">
        <h2 id="details-title">Details</h2>
        <dl className="block-body details">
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
