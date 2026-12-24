import { useEffect, useRef } from 'react';
import { useExit } from '../motion/motion';
import { useApp, type Toast } from '../state/store';

const TOAST_MS = 4000;

/** Shows the latest message. Screen readers get the same text from the status region. */
export function ToastHost() {
  const toast = useApp((s) => s.toast);
  const message = useApp((s) => s.message);
  return (
    <>
      <div className="sr-only" role="status">
        {/* A new element per message makes repeated texts announce again. */}
        <span key={message.n}>{message.text}</span>
      </div>
      <div className="toast-slot">{toast && <ToastCard key={toast.n} toast={toast} />}</div>
    </>
  );
}

function ToastCard({ toast }: { toast: Toast }) {
  const dismiss = useApp((s) => s.dismissToast);
  const undo = useApp((s) => s.undo);
  const redo = useApp((s) => s.redo);
  const ref = useRef<HTMLDivElement>(null);
  useExit(ref, 'translateX(6px)');

  useEffect(() => {
    let timer = setTimeout(dismiss, TOAST_MS);
    const el = ref.current;
    // Do not take the button away while someone is about to use it.
    const hold = () => clearTimeout(timer);
    const resume = () => {
      clearTimeout(timer);
      timer = setTimeout(dismiss, TOAST_MS);
    };
    el?.addEventListener('pointerover', hold);
    el?.addEventListener('focusin', hold);
    el?.addEventListener('pointerout', resume);
    el?.addEventListener('focusout', resume);
    return () => clearTimeout(timer);
  }, [dismiss]);

  return (
    <div ref={ref} className="toast" role="group" aria-label="Latest change">
      <span className="toast-text">{toast.text}</span>
      {toast.action && (
        <button type="button" onClick={toast.action === 'undo' ? undo : redo}>
          {toast.action === 'undo' ? 'Undo' : 'Redo'}
        </button>
      )}
    </div>
  );
}
