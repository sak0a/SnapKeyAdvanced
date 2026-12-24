import { GROUPS_COPY, NO_GAME_CLAIMS, REMAPS_COPY } from '../copy';
import { useApp } from '../state/store';
import { Dialog } from './Dialog';

import { Button, Tag } from './ui';

/** What is live, what is only simulated, and privacy. Shown on the first run and on request. */
export function Welcome() {
  const open = useApp((s) => s.welcomeOpen);
  const setOpen = useApp((s) => s.setWelcomeOpen);
  const setView = useApp((s) => s.setView);
  const newBinding = useApp((s) => s.newBinding);
  if (!open) return null;
  const close = () => setOpen(false);
  // After the dialog has given the focus back.
  const leave = (then: () => void) => {
    close();
    setTimeout(then);
  };
  return (
    <Dialog
      title="How SnapKey works"
      size="welcome"
      onClose={close}
      footer={
        <>
          <Button variant="ghost" onClick={() => leave(() => setView('test'))}>
            Open the Test bench
          </Button>
          <Button variant="primary" data-first onClick={() => leave(newBinding)}>
            Remap a key
          </Button>
        </>
      }
    >
      <div className="panels">
        <section>
          <div className="panel-art" aria-hidden>
            <span className="disc" data-kind="from">
              A
            </span>
            <span className="wire" />
            <span className="disc" data-kind="to">
              B
            </span>
            <span className="panel-caption">A acts as B</span>
          </div>
          <h3>Remaps</h3>
          <Tag>Live when you switch it on</Tag>
          <p>{REMAPS_COPY.welcome}</p>
        </section>
        <section>
          <div className="panel-art duel" aria-hidden>
            <span className="disc" data-key="a">
              A
            </span>
            <span className="disc" data-key="d">
              D
            </span>
            <span className="panel-caption duel-text">
              <span>A held</span>
              <span>Both held: D wins</span>
            </span>
          </div>
          <h3>Key groups</h3>
          <Tag>{GROUPS_COPY.tag}</Tag>
          <p>{GROUPS_COPY.welcome.panel}</p>
        </section>
        <section>
          <div className="panel-art" aria-hidden>
            <span className="disc" data-kind="private">
              <svg viewBox="0 0 20 20">
                <path d="M6 9V6.5a4 4 0 0 1 8 0V9M4.5 9h11v7.5h-11Z" />
              </svg>
            </span>
            <span className="panel-caption">Nothing is sent</span>
          </div>
          <h3>Privacy</h3>
          <Tag>Stays on this computer</Tag>
          <p>
            No network access, no account and no record of what you type. Test results are gone when
            you leave the Test bench.
          </p>
        </section>
      </div>
      <p className="plain-words">
        <strong>{GROUPS_COPY.welcome.statement}</strong> {GROUPS_COPY.welcome.details}{' '}
        {NO_GAME_CLAIMS}
      </p>
    </Dialog>
  );
}
