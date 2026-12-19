import { useI18n } from '../../i18n/context';

export function ConnectionScreen({ offline, retry }: { offline: boolean; retry: () => void }) {
  const { t } = useI18n();
  return (
    <main className="connection-screen">
      <img className="connection-logo" src="/icon.svg" alt="" />
      <h1>{t('appName')}</h1>
      <p role="status">{t(offline ? 'onlineRequired' : 'loading')}</p>
      {offline && <button onClick={retry}>{t('retry')}</button>}
    </main>
  );
}
