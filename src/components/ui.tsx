import { CircleAlert, Info, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { keyName } from '../domain/keyboard';
import { LIMITS, type KeyCode, type Layout, type ValidationError } from '../domain/types';

interface ButtonProps extends ComponentProps<'button'> {
  variant?: 'default' | 'primary' | 'danger' | 'ghost';
  icon?: LucideIcon;
}

export function Button({ variant = 'default', icon: Icon, children, ...rest }: ButtonProps) {
  return (
    <button type="button" className="btn" data-variant={variant} {...rest}>
      {Icon && <Icon size={15} aria-hidden />}
      {children}
    </button>
  );
}

interface IconButtonProps extends ComponentProps<'button'> {
  icon: LucideIcon;
  label: string;
}

export function IconButton({ icon: Icon, label, ...rest }: IconButtonProps) {
  return (
    <button type="button" className="icon-btn" aria-label={label} title={label} {...rest}>
      <Icon size={16} aria-hidden />
    </button>
  );
}

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: string;
  labelledBy?: string;
  describedBy?: string;
}

export function Switch({
  checked,
  onChange,
  disabled,
  label,
  labelledBy,
  describedBy,
}: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      className="switch"
      aria-checked={checked}
      aria-label={label}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-track">
        <span className="switch-thumb" />
      </span>
      <span className="switch-text" aria-hidden>
        {checked ? 'On' : 'Off'}
      </span>
    </button>
  );
}

interface SegmentedProps<T extends string> {
  legend: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}

/** Native radio group drawn as a segmented control. */
export function Segmented<T extends string>({
  legend,
  value,
  options,
  onChange,
}: SegmentedProps<T>) {
  const name = useId();
  return (
    <fieldset className="segmented">
      <legend className="sr-only">{legend}</legend>
      {options.map((o) => (
        <label key={o.value}>
          <input
            type="radio"
            name={name}
            checked={o.value === value}
            onChange={() => onChange(o.value)}
          />
          <span>{o.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

const NOTICE_ICONS = { info: Info, warning: TriangleAlert, error: CircleAlert };

export function Notice({
  tone = 'info',
  children,
  action,
}: {
  tone?: keyof typeof NOTICE_ICONS;
  children: ReactNode;
  action?: ReactNode;
}) {
  const Icon = NOTICE_ICONS[tone];
  return (
    <div className="notice" data-tone={tone} role={tone === 'error' ? 'alert' : undefined}>
      <Icon size={16} aria-hidden />
      <div className="notice-body">{children}</div>
      {action}
    </div>
  );
}

export function KeyCap({ code, layout }: { code: KeyCode; layout: Layout }) {
  return <kbd className="keycap">{keyName(code, layout)}</kbd>;
}

export function KeyPair({ from, to, layout }: { from: KeyCode; to: KeyCode; layout: Layout }) {
  return (
    <span className="key-pair">
      <KeyCap code={from} layout={layout} />
      <span aria-hidden>→</span>
      <span className="sr-only">acts as</span>
      <KeyCap code={to} layout={layout} />
    </span>
  );
}

export function ErrorList({ errors }: { errors: ValidationError[] }) {
  return (
    <ul className="error-list">
      {errors.map((e, i) => (
        <li key={i}>
          <code>{e.path || 'file'}</code>
          <span>{e.message}</span>
        </li>
      ))}
    </ul>
  );
}

const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';

interface DialogProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
  wide?: boolean;
}

/** Modal on top of the native <dialog>: inert background, Escape, focus return. */
export function Dialog({ title, onClose, children, footer, wide }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const dialog = ref.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (opener?.isConnected) opener.focus();
      else document.getElementById('main')?.focus();
    };
  }, []);

  // Keep Tab inside the dialog instead of letting it leave for the browser frame.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.code !== 'Tab') return;
    const items = [...(ref.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
    const edge = event.shiftKey ? items[0] : items.at(-1);
    if (document.activeElement !== edge && document.activeElement !== ref.current) return;
    event.preventDefault();
    (event.shiftKey ? items.at(-1) : items[0])?.focus();
  };

  return (
    <dialog
      ref={ref}
      className="dialog"
      data-wide={wide || undefined}
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2 id={titleId}>{title}</h2>
        <IconButton icon={X} label="Close" onClick={onClose} />
      </header>
      <div className="dialog-body">{children}</div>
      <footer>{footer}</footer>
    </dialog>
  );
}

interface ConfirmProps {
  title: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
  children: ReactNode;
}

export function ConfirmDialog(p: ConfirmProps) {
  return (
    <Dialog
      title={p.title}
      onClose={p.onClose}
      footer={
        <>
          <Button onClick={p.onClose} autoFocus>
            Cancel
          </Button>
          <Button
            variant={p.danger ? 'danger' : 'primary'}
            onClick={() => {
              p.onConfirm();
              p.onClose();
            }}
          >
            {p.confirmLabel}
          </Button>
        </>
      }
    >
      {p.children}
    </Dialog>
  );
}

/** Text field that commits on Enter or blur and shows the name rules inline. */
export function NameField({
  label,
  value,
  onCommit,
  autoFocus,
}: {
  label: string;
  value: string;
  onCommit: (name: string) => boolean;
  autoFocus?: boolean;
}) {
  const id = useId();
  const [text, setText] = useState(value);
  // Follow outside changes such as undo.
  const [known, setKnown] = useState(value);
  if (known !== value) {
    setKnown(value);
    setText(value);
  }
  const cancelled = useRef(false);
  const trimmed = text.trim();
  const tooLong = [...trimmed].length > LIMITS.name;
  const error =
    trimmed === '' ? 'Enter a name.' : tooLong ? `Use at most ${LIMITS.name} characters.` : null;
  const commit = () => {
    if (error) return;
    if (trimmed === value || onCommit(trimmed)) setText(trimmed);
  };
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <div>
        <input
          id={id}
          className="input"
          value={text}
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={error !== null}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => {
            cancelled.current = false;
            setText(e.target.value);
          }}
          onBlur={() => {
            if (!cancelled.current) commit();
            cancelled.current = false;
          }}
          onKeyDown={(e) => {
            if (e.code === 'Enter' || e.code === 'NumpadEnter') commit();
            if (e.code === 'Escape') {
              cancelled.current = true;
              setText(value);
            }
          }}
        />
        {error && (
          <p id={`${id}-error`} className="field-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
