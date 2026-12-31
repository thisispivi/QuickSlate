import { useEffect, useRef } from 'react';
import {
  FolderIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  TrayIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react';
import { useI18n } from '../../i18n/context';
import type { DraftStore } from '../sync/draft-store';

function focusWhenVisible(selector: string, frames = 30) {
  const target = Array.from(document.querySelectorAll<HTMLElement>(selector)).find((element) =>
    element.checkVisibility(),
  );
  if (target) target.focus();
  else if (frames) requestAnimationFrame(() => focusWhenVisible(selector, frames - 1));
}

export function SkipLinks({
  editorTarget,
  onShowList,
  onShowEditor,
}: {
  editorTarget: 'note' | 'search' | null;
  onShowList: () => void;
  onShowEditor: () => void;
}) {
  const { t } = useI18n();
  const waiting = useRef<HTMLAnchorElement | null>(null);
  const target = editorTarget === 'note' ? '.markdown-editor, .prose-editor' : '#note-search';
  useEffect(() => {
    if (!editorTarget || !waiting.current) return;
    if (document.activeElement === waiting.current) focusWhenVisible(target);
    waiting.current = null;
  }, [editorTarget, target]);
  return (
    <div className="skip-links">
      <a
        href="#note-search"
        onClick={(event) => {
          event.preventDefault();
          onShowList();
          focusWhenVisible('[role="option"][tabindex="0"], #note-search');
        }}
      >
        {t('skipToNotes')}
      </a>
      <a
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          onShowEditor();
          if (editorTarget) focusWhenVisible(target);
          else waiting.current = event.currentTarget;
        }}
      >
        {t('skipToEditor')}
      </a>
    </div>
  );
}

export function MobileBottomNav({
  inbox,
  onInbox,
  onFolders,
  onSearch,
  onNew,
}: {
  inbox: boolean;
  onInbox: () => void;
  onFolders: () => void;
  onSearch: () => void;
  onNew: () => void;
}) {
  const { t } = useI18n();
  return (
    <nav className="mobile-bottom">
      <button
        className={inbox ? 'active' : ''}
        aria-current={inbox ? 'page' : undefined}
        onClick={onInbox}
      >
        <TrayIcon />
        {t('inbox')}
      </button>
      <button
        onClick={() => {
          onFolders();
          requestAnimationFrame(() =>
            document
              .querySelector<HTMLElement>('.folder-tree [tabindex="0"], .section-label button')
              ?.focus(),
          );
        }}
      >
        <FolderIcon />
        {t('folders')}
      </button>
      <button onClick={onSearch}>
        <MagnifyingGlassIcon />
        {t('search')}
      </button>
      <button className="mobile-capture" aria-label={t('newNote')} onClick={onNew}>
        <PlusIcon />
      </button>
    </nav>
  );
}

export function SyncBanner({
  status,
  onLogin,
  onRetry,
}: {
  status: ReturnType<DraftStore['getSnapshot']>['status'];
  onLogin: () => void;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  if (status !== 'syncError' && status !== 'sessionExpired' && status !== 'storageError')
    return null;
  return (
    <div className="sync-banner" role="alert">
      <WarningCircleIcon aria-hidden />
      {t(status)}
      <button onClick={status === 'sessionExpired' ? onLogin : onRetry}>
        {t(status === 'sessionExpired' ? 'login' : 'retry')}
      </button>
    </div>
  );
}
