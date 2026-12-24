import { X } from 'lucide-react';
import {
  useId,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { useExit } from '../motion/motion';
import { useApp } from '../state/store';
import { Button, IconButton } from './ui';
import { controlAt, dragWindow, inStrip } from './WindowControls';

const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';

interface ModalProps {
  className: string;
  onClose: () => void;
  /** Close when the backdrop is clicked. Only for dialogs that hold no work. */
  light?: boolean;
  label?: string;
  labelledBy?: string;
  children: ReactNode;
}

/** Native `<dialog>`: inert background, Escape, focus return. */
export function Modal({ className, onClose, light, label, labelledBy, children }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const frame = useApp((s) => s.backend.window);
  useExit(ref, 'scale(0.97)');

  useLayoutEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    // React's autoFocus runs while the dialog is still closed.
    dialog.querySelector<HTMLElement>('[data-first]')?.focus();
    return () => {
      dialog.close();
      if (opener?.isConnected && opener !== document.body) opener.focus();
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
      className={className}
      aria-label={label}
      aria-labelledby={labelledBy}
      onKeyDown={onKeyDown}
      onMouseDown={(e: MouseEvent) => {
        if (e.target !== ref.current) return;
        // The backdrop covers the title bar, which still has to work.
        if (frame && inStrip(e)) {
          if (!controlAt(e)) dragWindow(e, frame);
        } else if (light) onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) controlAt(e)?.click();
      }}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      {children}
    </dialog>
  );
}

interface DialogProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
  size?: 'wide' | 'welcome';
}

export function Dialog({ title, onClose, children, footer, size }: DialogProps) {
  const titleId = useId();
  return (
    <Modal className={`dialog ${size ?? ''}`} labelledBy={titleId} onClose={onClose}>
      <header>
        <h2 id={titleId}>{title}</h2>
        <IconButton icon={X} label="Close" onClick={onClose} />
      </header>
      <div className="dialog-body">{children}</div>
      <footer>{footer}</footer>
    </Modal>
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
          <Button onClick={p.onClose} data-first>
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
