import { useId, useState } from 'react';
import { ArrowRightIcon, NotePencilIcon } from '@phosphor-icons/react';
import { api, okSchema } from '../sync/api';
import { useI18n, errorKey } from '../../i18n/context';

export function Login({ setup, onLogin }: { setup: boolean; onLogin: () => void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const hintId = useId();
  return (
    <main className="auth-page">
      <div className="auth-brand">
        <span className="brand-symbol">
          <NotePencilIcon weight="bold" />
        </span>
        {t('appName')}
      </div>
      <section className="auth-card">
        <span className="eyebrow">{t('welcome')}</span>
        <h1>{t(setup ? 'setupTitle' : 'loginTitle')}</h1>
        <p>{t(setup ? 'setupBody' : 'loginBody')}</p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            setBusy(true);
            setError('');
            void api(`/auth/${setup ? 'setup' : 'login'}`, okSchema, {
              method: 'POST',
              body: JSON.stringify({
                username: data.get('username'),
                password: data.get('password'),
                token: data.get('token'),
              }),
            })
              .then(onLogin)
              .catch((error: unknown) => setError(t(errorKey(error))))
              .finally(() => setBusy(false));
          }}
        >
          <label>
            {t('username')}
            <input name="username" autoComplete="username" autoFocus required maxLength={100} />
          </label>
          <label>
            {t('password')}
            <input
              name="password"
              type="password"
              autoComplete={setup ? 'new-password' : 'current-password'}
              minLength={12}
              maxLength={200}
              required
              aria-describedby={setup ? `${hintId}-password` : undefined}
            />
          </label>
          {setup && <small id={`${hintId}-password`}>{t('passwordHint')}</small>}
          {setup && (
            <>
              <label>
                {t('setupToken')}
                <input
                  name="token"
                  type="password"
                  autoComplete="off"
                  required
                  aria-describedby={`${hintId}-token`}
                />
              </label>
              <small id={`${hintId}-token`}>{t('setupTokenHint')}</small>
            </>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="primary" disabled={busy}>
            {t(busy ? 'loading' : setup ? 'createAccount' : 'login')}
            <ArrowRightIcon />
          </button>
        </form>
      </section>
      <p className="auth-footer">{t('tagline')}</p>
    </main>
  );
}
