import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUUpLeftIcon, CheckCircleIcon, WarningCircleIcon, XIcon } from '@phosphor-icons/react';
import { useI18n } from '../i18n/context';

export type Notify = (message: string, undo?: () => void, tone?: 'success' | 'error') => void;

interface ToastMessage {
  id: number;
  message: string;
  undo?: () => void;
  tone: 'success' | 'error';
}

export function useToast() {
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const count = useRef(0);
  const notify = useCallback<Notify>((message, undo, tone = 'success') => {
    count.current += 1;
    setToast({ id: count.current, message, undo, tone });
  }, []);
  const dismiss = useCallback(() => setToast(null), []);
  return { toast, notify, dismiss };
}

export function ToastRegion({
  toast,
  onDismiss,
}: {
  toast: ToastMessage | null;
  onDismiss: () => void;
}) {
  return (
    <div className="toast-region" role="status">
      {toast && <Toast key={toast.id} toast={toast} onDismiss={onDismiss} />}
    </div>
  );
}

function Toast({ toast, onDismiss }: { toast: ToastMessage; onDismiss: () => void }) {
  const { t } = useI18n();
  const [held, setHeld] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const close = useCallback(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) onDismiss();
    else setLeaving(true);
  }, [onDismiss]);
  useEffect(() => {
    if (held) return;
    const timer = setTimeout(close, toast.undo ? 10_000 : 5_000);
    return () => clearTimeout(timer);
  }, [toast, held, close]);
  return (
    <div
      className={`toast ${leaving ? 'leaving' : ''}`}
      onAnimationEnd={(event) => {
        if (leaving && event.target === event.currentTarget) onDismiss();
      }}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setHeld(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') close();
      }}
    >
      {toast.tone === 'error' ? (
        <WarningCircleIcon className="toast-icon error" aria-hidden />
      ) : (
        <CheckCircleIcon className="toast-icon" aria-hidden />
      )}
      <span>{toast.message}</span>
      {toast.undo && (
        <button
          onClick={() => {
            toast.undo?.();
            onDismiss();
          }}
        >
          <ArrowUUpLeftIcon aria-hidden />
          {t('undo')}
        </button>
      )}
      <button className="icon-button" aria-label={t('close')} onClick={close}>
        <XIcon />
      </button>
    </div>
  );
}
