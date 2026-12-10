import { useEffect, useState } from 'react';
import { useI18n } from '../../i18n/context';

export function EditorSkeleton() {
  const { t } = useI18n();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), 150);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="editor-skeleton" aria-busy="true">
      {shown && (
        <>
          <span className="visually-hidden" role="status">
            {t('loading')}
          </span>
          <div className="skeleton-toolbar" />
          <div className="skeleton-line" />
          <div className="skeleton-line" />
          <div className="skeleton-line" />
        </>
      )}
    </div>
  );
}
