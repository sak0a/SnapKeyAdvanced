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
import { Button, IconButton } from './ui';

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

/** Native `<dialog>`: inert background, Escape, focus return. Grows out of its opener. */
export function Modal({ className, onClose, light, label, labelledBy, children }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useExit(ref, 'scale(0.97)');

  useLayoutEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    const from = opener?.getBoundingClientRect();
    const box = dialog.getBoundingClientRect();
    if (from && from.width > 0 && from.width < innerWidth / 2)
      dialog.style.transformOrigin = `${from.left + from.width / 2 - box.left}px ${from.top + from.height / 2 - box.top}px`;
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
      onPointerDown={(e: MouseEvent) => {
        if (light && e.target === ref.current) onClose();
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
  wide?: boolean;
}

export function Dialog({ title, onClose, children, footer, wide }: DialogProps) {
  const titleId = useId();
  return (
    <Modal className={wide ? 'dialog wide' : 'dialog'} labelledBy={titleId} onClose={onClose}>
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
