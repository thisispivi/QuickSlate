import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/context';

export function ResultStatus({ query, count }: { query: string; count: number }) {
  const { t } = useI18n();
  const [message, setMessage] = useState('');
  useEffect(() => {
    const timer = setTimeout(
      () => setMessage(query.trim() ? t(count ? 'results_other' : 'noResults', { count }) : ''),
      600,
    );
    return () => clearTimeout(timer);
  }, [query, count, t]);
  return (
    <span className="visually-hidden" role="status">
      {message}
    </span>
  );
}
