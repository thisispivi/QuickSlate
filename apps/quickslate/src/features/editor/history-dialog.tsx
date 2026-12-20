import { useEffect, useState } from 'react';
import { z } from 'zod';
import { Dialog } from '../../components/dialog';
import { revisionSchema } from '../../shared/contracts';
import { api } from '../sync/api';
import { useI18n, errorKey } from '../../i18n/context';

type Revision = z.infer<typeof revisionSchema>;
export function HistoryDialog({
  noteId,
  onClose,
  onRestore,
}: {
  noteId: string;
  onClose: () => void;
  onRestore: (revision: Revision) => void;
}) {
  const { t, locale } = useI18n();
  const [revisions, setRevisions] = useState<Revision[]>([]);
  const [selected, setSelected] = useState<Revision | null>(null);
  const [error, setError] = useState('');
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void api(`/notes/${noteId}/revisions?offset=${offset}`, z.array(revisionSchema))
      .then((rows) => {
        if (!cancelled) {
          setRevisions((previous) => (offset ? [...previous, ...rows] : rows));
          setHasMore(rows.length === 30);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) setError(t(errorKey(error)));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [noteId, offset, t]);
  return (
    <Dialog title={t('revisions')} onClose={onClose} size="lg">
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="history-layout">
        <div className="history-list">
          {revisions.map((revision) => (
            <button
              className={selected?.id === revision.id ? 'active' : ''}
              aria-current={selected?.id === revision.id ? 'true' : undefined}
              key={revision.id}
              onClick={() => setSelected(revision)}
            >
              <strong>{t('version', { number: revision.version })}</strong>
              <time>
                {new Intl.DateTimeFormat(locale, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }).format(new Date(revision.createdAt))}
              </time>
            </button>
          ))}
          {loading ? (
            <p className="settings-loading" role="status">
              <span className="spinner" aria-hidden />
              {t('loading')}
            </p>
          ) : (
            !revisions.length && !error && <p>{t('historyEmpty')}</p>
          )}
          {hasMore && !loading && (
            <button className="load-more" onClick={() => setOffset(revisions.length)}>
              {t('loadMore')}
            </button>
          )}
        </div>
        <div className="revision-preview">
          {selected ? (
            <>
              <h3>{selected.title}</h3>
              <pre>{selected.content}</pre>
              <button className="primary" onClick={() => onRestore(selected)}>
                {t('restoreRevision')}
              </button>
            </>
          ) : (
            <p>{t('selectRevision')}</p>
          )}
        </div>
      </div>
    </Dialog>
  );
}
