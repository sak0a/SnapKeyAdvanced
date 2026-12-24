import { CircleAlert, Info, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useId, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { LIMITS, type ValidationError } from '../domain/types';
import { useSlidingMarker } from '../motion/motion';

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
  /** Tooltip text when it says more than the label. */
  tip?: string;
  /** Shortcut shown in the tooltip, e.g. "Ctrl+Z". */
  keys?: string;
}

export function IconButton({ icon: Icon, label, tip, keys, ...rest }: IconButtonProps) {
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={label}
      aria-description={tip}
      aria-keyshortcuts={keys?.replace('Ctrl', 'Control')}
      data-tip={tip ?? label}
      data-tip-keys={keys}
      {...rest}
    >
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
  options: { value: T; label: string; icon?: LucideIcon }[];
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
  const root = useRef<HTMLFieldSetElement>(null);
  useSlidingMarker(root, 'label:has(:checked)', `${value} ${options.map((o) => o.label).join()}`);
  return (
    <fieldset ref={root} className="segmented">
      <legend className="sr-only">{legend}</legend>
      <span className="segmented-thumb" aria-hidden />
      {options.map(({ icon: Icon, ...o }) => (
        <label key={o.value}>
          <input
            type="radio"
            name={name}
            checked={o.value === value}
            onChange={() => onChange(o.value)}
          />
          <span>
            {Icon && <Icon size={14} aria-hidden />}
            {o.label}
          </span>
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

/** Empty state: what goes here and the one thing to do about it. */
export function Empty(p: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <span className="empty-art" aria-hidden>
        <i />
        <i />
      </span>
      <div className="grow">
        <p className="empty-title">{p.title}</p>
        <p className="muted">{p.children}</p>
      </div>
      {p.action}
    </div>
  );
}
