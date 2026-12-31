import { useCallback, useEffect, useRef, useState } from 'react';
import { zip } from 'fflate';
import {
  DownloadSimpleIcon,
  UploadSimpleIcon,
  FolderOpenIcon,
  SignOutIcon,
  KeyIcon,
  DevicesIcon,
} from '@phosphor-icons/react';
import { LoadError } from '../../components/load-error';
import type { Notify } from '../../components/toast';
import { deviceName } from './device-name';
import type { BackupStatus, DeviceSession } from '../../shared/contracts';
import { backupStatusSchema, importResultSchema, sessionsSchema } from '../../shared/contracts';
import { useI18n, errorKey } from '../../i18n/context';
import type { MessageKey } from '../../i18n/messages';
import { api, okSchema } from '../sync/api';

function Loading() {
  const { t } = useI18n();
  return (
    <p className="settings-loading" role="status">
      <span className="spinner" aria-hidden />
      {t('loading')}
    </p>
  );
}

async function archive(files: FileList) {
  const entries: Record<string, Uint8Array> = {};
  for (const file of Array.from(files))
    if (file.name.endsWith('.md'))
      entries[file.webkitRelativePath || file.name] = new Uint8Array(await file.arrayBuffer());
  const data = await new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) =>
    zip(entries, (error, result) => (error ? reject(error) : resolve(new Uint8Array(result)))),
  );
  return new Blob([data], { type: 'application/zip' });
}

export function TransferPanel({ notify, onImported }: { notify: Notify; onImported: () => void }) {
  const { t } = useI18n();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const directoryRef = useRef<HTMLInputElement>(null);
  async function importFiles(files: FileList, folder: boolean) {
    const single = files[0];
    if (!single) return;
    setBusy(true);
    setError('');
    try {
      const many = folder || files.length > 1;
      const form = new FormData();
      form.append('file', many ? await archive(files) : single, many ? 'notes.zip' : single.name);
      const result = await api('/import', importResultSchema, { method: 'POST', body: form });
      notify(t('imported', { count: result.count }));
      onImported();
    } catch (caught) {
      setError(t(errorKey(caught)));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <section className="settings-group">
        <h4>{t('exportWorkspace')}</h4>
        <p>{t('exportHint')}</p>
        <a className="button" href="/api/export" download>
          <DownloadSimpleIcon aria-hidden />
          {t('exportWorkspace')}
        </a>
      </section>
      <section className="settings-section">
        <h4>{t('import')}</h4>
        <p>{t('importHint')}</p>
        <div className="button-row">
          <button
            className="button"
            disabled={busy}
            aria-busy={busy}
            onClick={() => fileRef.current?.click()}
          >
            {busy ? <span className="spinner" aria-hidden /> : <UploadSimpleIcon aria-hidden />}
            {t(busy ? 'importing' : 'importFiles')}
          </button>
          <button className="button" disabled={busy} onClick={() => directoryRef.current?.click()}>
            <FolderOpenIcon aria-hidden />
            {t('importFolder')}
          </button>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <input
          ref={fileRef}
          type="file"
          accept=".md,.zip"
          multiple
          hidden
          onChange={(event) => {
            if (event.target.files) void importFiles(event.target.files, false);
            event.target.value = '';
          }}
        />
        <input
          ref={directoryRef}
          type="file"
          multiple
          hidden
          {...{ webkitdirectory: '' }}
          onChange={(event) => {
            if (event.target.files) void importFiles(event.target.files, true);
            event.target.value = '';
          }}
        />
      </section>
    </>
  );
}

export function BackupPanel() {
  const { t, locale } = useI18n();
  const [backup, setBackup] = useState<BackupStatus | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const load = useCallback(() => {
    setError(null);
    setBackup(null);
    void api('/backup-status', backupStatusSchema)
      .then(setBackup)
      .catch((caught: unknown) => setError(errorKey(caught)));
  }, []);
  useEffect(load, [load]);
  if (error) return <LoadError message={t(error)} onRetry={load} />;
  if (!backup) return <Loading />;
  return (
    <>
      {backup.overdue && (
        <p className="error" role="alert">
          {t('backupOverdue')}
        </p>
      )}
      <p className="settings-status">
        {backup.last
          ? t('lastBackup', {
              date: new Intl.DateTimeFormat(locale, {
                dateStyle: 'medium',
                timeStyle: 'short',
              }).format(new Date(backup.last.completedAt)),
            })
          : t('backupNever')}
      </p>
      <p>{t('backupPolicy', { hours: backup.intervalHours, days: backup.retentionDays })}</p>
      <p>{t('backupHint')}</p>
    </>
  );
}

export function AccountPanel({ notify, onLogout }: { notify: Notify; onLogout: () => void }) {
  const { t, locale } = useI18n();
  const [sessions, setSessions] = useState<DeviceSession[] | null>(null);
  const [sessionsError, setSessionsError] = useState<MessageKey | null>(null);
  const [passwordError, setPasswordError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const loadSessions = useCallback(() => {
    setSessionsError(null);
    void api('/auth/sessions', sessionsSchema)
      .then(setSessions)
      .catch((caught: unknown) => setSessionsError(errorKey(caught)));
  }, []);
  useEffect(loadSessions, [loadSessions]);
  const sessionDate = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'medium' });
  const sessionLabel = (session: DeviceSession) => {
    if (session.current) return t('thisSession');
    const device = deviceName(session.agent);
    return device ? t('sessionAgent', device) : session.agent.slice(0, 70);
  };
  const others = sessions?.some((session) => !session.current) ?? false;
  return (
    <>
      <section className="settings-group">
        <h4>{t('changePassword')}</h4>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const data = new FormData(form);
            setBusy(true);
            setPasswordError('');
            void api('/auth/password', okSchema, {
              method: 'POST',
              body: JSON.stringify({
                current: data.get('current'),
                password: data.get('password'),
              }),
            })
              .then(() => {
                form.reset();
                notify(t('passwordChanged'));
                setSessions((list) => list?.filter((session) => session.current) ?? list);
              })
              .catch((caught: unknown) => setPasswordError(t(errorKey(caught))))
              .finally(() => setBusy(false));
          }}
        >
          <label>
            {t('currentPassword')}
            <input
              type="password"
              name="current"
              autoComplete="current-password"
              required
              aria-invalid={passwordError ? true : undefined}
              aria-describedby={passwordError ? 'password-error' : undefined}
            />
          </label>
          <label>
            {t('newPassword')}
            <input
              type="password"
              name="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={200}
              required
            />
            <small>{t('passwordHint')}</small>
          </label>
          {passwordError && (
            <p className="error" id="password-error" role="alert">
              {passwordError}
            </p>
          )}
          <button className="button" disabled={busy} aria-busy={busy}>
            {busy ? <span className="spinner" aria-hidden /> : <KeyIcon aria-hidden />}
            {t('changePassword')}
          </button>
        </form>
      </section>
      <section className="settings-section">
        <h4>{t('sessions')}</h4>
        {sessionsError ? (
          <LoadError message={t(sessionsError)} onRetry={loadSessions} />
        ) : !sessions ? (
          <Loading />
        ) : (
          <ul className="session-list">
            {sessions.map((session, index) => (
              <li key={index}>
                <strong>{sessionLabel(session)}</strong>
                <small>
                  {t('signedInAt', { date: sessionDate.format(new Date(session.createdAt)) })}
                  <br />
                  {t('lastSeenAt', { date: sessionDate.format(new Date(session.lastSeenAt)) })}
                </small>
              </li>
            ))}
          </ul>
        )}
        <button
          className="button"
          disabled={!others || revoking}
          aria-busy={revoking}
          onClick={() => {
            setRevoking(true);
            void api('/auth/revoke-others', okSchema, { method: 'POST', body: '{}' })
              .then(() => {
                setSessions((list) => list?.filter((session) => session.current) ?? list);
                notify(t('othersSignedOut'));
              })
              .catch((caught: unknown) => notify(t(errorKey(caught)), undefined, 'error'))
              .finally(() => setRevoking(false));
          }}
        >
          {revoking ? <span className="spinner" aria-hidden /> : <DevicesIcon aria-hidden />}
          {t('revokeOthers')}
        </button>
      </section>
      <section className="settings-section">
        <button className="button danger" onClick={onLogout}>
          <SignOutIcon aria-hidden />
          {t('logout')}
        </button>
      </section>
    </>
  );
}
