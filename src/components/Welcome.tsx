import { X } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { APP_RULES_COPY, GROUPS_COPY, NO_GAME_CLAIMS, REMAPS_COPY } from '../copy';
import { useApp } from '../state/store';
import { Logo } from './Logo';
import { Modal } from './Dialog';
import { Button, IconButton, Tag } from './ui';

interface Step {
  id: string;
  title: string;
  tag?: string;
  art: ReactNode;
  body: ReactNode;
}

/** The two discs and the wire that stand for "A acts as B". */
const RemapArt = (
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
);

/** A is held, D joins and wins, D is let go — a tiny loop, still under reduced motion. */
const GroupsArt = (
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
);

const RulesArt = (
  <div className="panel-art rules-art" aria-hidden>
    <span className="chip">game.exe</span>
    <span className="wire" />
    <span className="chip chip-on">Profile + groups</span>
    <span className="panel-caption">Switches with the app in front</span>
  </div>
);

const PrivacyArt = (
  <div className="panel-art" aria-hidden>
    <span className="disc" data-kind="private">
      <svg viewBox="0 0 20 20">
        <path d="M6 9V6.5a4 4 0 0 1 8 0V9M4.5 9h11v7.5h-11Z" />
      </svg>
    </span>
    <span className="panel-caption">Nothing leaves this computer</span>
  </div>
);

const STEPS: Step[] = [
  {
    id: 'welcome',
    title: 'Welcome to SnapKey',
    art: (
      <div className="panel-art hero" aria-hidden>
        <Logo size={64} />
      </div>
    ),
    body: (
      <p>
        SnapKey Advanced remaps keys on your keyboard and lets you test how combinations behave. It
        is off until you switch it on, and everything stays on this computer. This tour takes about
        a minute — you can skip it any time.
      </p>
    ),
  },
  {
    id: 'remaps',
    title: 'Remap keys',
    tag: 'Live when you switch it on',
    art: RemapArt,
    body: <p>{REMAPS_COPY.welcome}</p>,
  },
  {
    id: 'groups',
    title: 'Key groups',
    tag: GROUPS_COPY.tag,
    art: GroupsArt,
    body: (
      <>
        <p>{GROUPS_COPY.welcome.panel}</p>
        <p className="plain-words">
          <strong>{GROUPS_COPY.welcome.statement}</strong> With A and D in a last-input group, A
          then D sends D; let go of D and A takes over again.
        </p>
      </>
    ),
  },
  {
    id: 'app-rules',
    title: 'App rules',
    tag: 'Per app, automatic',
    art: RulesArt,
    body: (
      <>
        <p>{APP_RULES_COPY.purpose}</p>
        <p className="muted">{APP_RULES_COPY.noRule}</p>
      </>
    ),
  },
  {
    id: 'privacy',
    title: 'Privacy & consent',
    tag: 'Stays on this computer',
    art: PrivacyArt,
    body: (
      <>
        <p>
          No network access, no account and no record of what you type. Test results are gone when
          you leave the Test bench.
        </p>
        <p className="plain-words">{NO_GAME_CLAIMS}</p>
      </>
    ),
  },
];

/** A guided, skippable, re-openable tour. Shown on a fresh or migrated config, and on request. */
export function Welcome() {
  const open = useApp((s) => s.welcomeOpen);
  const setOpen = useApp((s) => s.setWelcomeOpen);
  const setView = useApp((s) => s.setView);
  const [step, setStep] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  const primary = useRef<HTMLButtonElement>(null);

  // Always start at the beginning when the tour is (re)opened.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setStep(0);
  }
  // Keep Enter on the forward action: move focus there as the step changes.
  useEffect(() => {
    if (open) primary.current?.focus();
  }, [open, step]);

  if (!open) return null;
  const close = () => setOpen(false);
  const last = step === STEPS.length - 1;
  const go = (to: number) => setStep(Math.min(STEPS.length - 1, Math.max(0, to)));
  const next = () => (last ? finish() : go(step + 1));
  const finish = () => {
    close();
    // After the dialog has handed focus back.
    setTimeout(() => setView('bindings'));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLButtonElement && e.target.dataset.dot === undefined) {
      if (e.code === 'ArrowRight') next();
      else if (e.code === 'ArrowLeft') go(step - 1);
      else return;
      e.preventDefault();
    }
  };

  const current = STEPS[step];
  if (!current) return null;

  return (
    <Modal className="dialog onboard" label="How SnapKey works" onClose={close}>
      <div className="onboard-inner" onKeyDown={onKeyDown}>
        <header>
          <p className="eyebrow" aria-hidden>
            Step {step + 1} of {STEPS.length}
          </p>
          <IconButton icon={X} label="Skip the tour" onClick={close} />
        </header>
        <div className="onboard-body">
          <div className="onboard-step" key={current.id}>
            {current.art}
            <h2>{current.title}</h2>
            {current.tag && <Tag>{current.tag}</Tag>}
            <div className="onboard-copy">{current.body}</div>
          </div>
        </div>
        <p className="sr-only" aria-live="polite">
          Step {step + 1} of {STEPS.length}: {current.title}
        </p>
        <footer className="onboard-footer">
          <div className="dots" role="tablist" aria-label="Tour steps">
            {STEPS.map((s, i) => (
              <button
                key={s.id}
                type="button"
                data-dot
                className="dot"
                role="tab"
                aria-selected={i === step}
                aria-label={`Step ${i + 1}: ${s.title}`}
                aria-current={i === step ? 'step' : undefined}
                onClick={() => go(i)}
              />
            ))}
          </div>
          <div className="row">
            <Button variant="ghost" onClick={close}>
              Skip
            </Button>
            {step > 0 && <Button onClick={() => go(step - 1)}>Back</Button>}
            <Button variant="primary" ref={primary} data-first onClick={next}>
              {last ? 'Get started' : 'Next'}
            </Button>
          </div>
        </footer>
      </div>
    </Modal>
  );
}
