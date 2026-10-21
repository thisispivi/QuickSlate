import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { XIcon } from '@phosphor-icons/react';
import { useI18n } from '../i18n/context';

/**
 * Native modal dialog. Focuses the descendant marked `data-autofocus` on open, plays its exit
 * transition before calling `onClose`, and returns focus to the element focused when it opened.
 * Descendants marked `data-dialog-close` close it like the Close button.
 */
export function Dialog({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const { t } = useI18n();
  const [opener] = useState(() => document.activeElement);
  const closed = useEffectEvent(onClose);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    let mounted = true;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    const finish = () => {
      void Promise.allSettled(dialog.getAnimations().map(({ finished }) => finished)).then(() => {
        if (mounted) closed();
      });
    };
    dialog.addEventListener('close', finish);
    return () => {
      mounted = false;
      dialog.removeEventListener('close', finish);
      dialog.close();
      const focused = document.activeElement;
      if (
        opener instanceof HTMLElement &&
        opener.isConnected &&
        (!focused || focused === document.body)
      )
        opener.focus();
    };
  }, [opener]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={wide ? 'dialog dialog-wide' : 'dialog'}
      onClick={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        const outside =
          event.target === event.currentTarget &&
          (event.clientX < box.left ||
            event.clientX > box.right ||
            event.clientY < box.top ||
            event.clientY > box.bottom);
        if (
          outside ||
          (event.target instanceof Element && event.target.closest('[data-dialog-close]'))
        )
          event.currentTarget.close();
      }}
    >
      <div className="dialog-heading">
        <h2 id={titleId}>{title}</h2>
        <button className="icon-button" aria-label={t('close')} data-dialog-close>
          <XIcon />
        </button>
      </div>
      {children}
    </dialog>
  );
}
