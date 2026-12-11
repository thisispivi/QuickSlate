import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { zip } from 'fflate';
import {
  SunIcon,
  MoonIcon,
  DesktopIcon,
  DownloadSimpleIcon,
  UploadSimpleIcon,
  FolderOpenIcon,
  SignOutIcon,
  PaletteIcon,
  DatabaseIcon,
  UserCircleIcon,
  KeyIcon,
  DevicesIcon,
  KeyboardIcon,
} from '@phosphor-icons/react';
import britain from 'circle-flags/flags/gb.svg';
import italy from 'circle-flags/flags/it.svg';
import { Dialog } from '../../components/dialog';
import { LoadError } from '../../components/load-error';
import { Select } from '../../components/select';
import { deviceName } from './device-name';
import type { Preferences } from '../../shared/contracts';
import { useI18n, errorKey } from '../../i18n/context';
import { moveFocus } from '../../components/roving';
import type { MessageKey } from '../../i18n/messages';
import { api, okSchema } from '../sync/api';

const backupSchema = z.object({
  last: z
    .object({ completedAt: z.string(), nextAt: z.string().optional() })
    .passthrough()
    .nullable(),
  retentionDays: z.number(),
  intervalHours: z.number(),
});
const sessionsSchema = z.array(
  z.object({
    current: z.boolean(),
    createdAt: z.string(),
    expiresAt: z.string(),
    agent: z.string(),
  }),
);

declare const __APP_VERSION__: string;
const appVersion = __APP_VERSION__;
const repositoryUrl = 'https://github.com/thisispivi/QuickSlate';
const authorUrl = 'https://linktree.pivi.dev/';

export function SettingsDialog({
  preferences,
  onPreferences,
  onClose,
  onLogout,
  onImported,
  onShortcuts,
  notify,
}: {
  preferences: Preferences;
  onPreferences: (changes: Partial<Preferences>) => void;
  onClose: () => void;
  onShortcuts: () => void;
  onLogout: () => void;
  onImported: () => void;
  notify: (message: string) => void;
}) {
  const { t, locale } = useI18n();
  const [tab, setTab] = useState<'appearance' | 'data' | 'account'>('appearance');
  const [backup, setBackup] = useState<z.infer<typeof backupSchema> | null>(null);
  const [sessions, setSessions] = useState<z.infer<typeof sessionsSchema>>([]);
  const [backupError, setBackupError] = useState<MessageKey | null>(null);
  const [sessionsError, setSessionsError] = useState<MessageKey | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const directoryRef = useRef<HTMLInputElement>(null);
  const loadBackup = useCallback(() => {
    setBackupError(null);
    void api('/backup-status', backupSchema)
      .then(setBackup)
      .catch((error: unknown) => setBackupError(errorKey(error)));
  }, []);
  const loadSessions = useCallback(() => {
    setSessionsError(null);
    void api('/auth/sessions', sessionsSchema)
      .then(setSessions)
      .catch((error: unknown) => setSessionsError(errorKey(error)));
  }, []);
  useEffect(() => {
    loadBackup();
    loadSessions();
  }, [loadBackup, loadSessions]);
  function sessionLabel(session: z.infer<typeof sessionsSchema>[number]) {
    if (session.current) return t('thisSession');
    const device = deviceName(session.agent);
    return device ? t('sessionAgent', device) : session.agent.slice(0, 70);
  }
  async function importFiles(files: FileList, folder: boolean) {
    setBusy(true);
    setError('');
    try {
      let upload: Blob;
      let name: string;
      if (folder || files.length > 1) {
        const entries: Record<string, Uint8Array> = {};
        for (const file of Array.from(files))
          if (file.name.endsWith('.md'))
            entries[file.webkitRelativePath || file.name] = new Uint8Array(
              await file.arrayBuffer(),
            );
        const archive = await new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) =>
          zip(entries, (error, data) => (error ? reject(error) : resolve(new Uint8Array(data)))),
        );
        upload = new Blob([archive], { type: 'application/zip' });
        name = 'notes.zip';
      } else {
        const file = files[0];
        if (!file) return;
        upload = file;
        name = file.name;
      }
      const form = new FormData();
      form.append('file', upload, name);
      const result = await api('/import', z.object({ count: z.number() }), {
        method: 'POST',
        body: form,
      });
      notify(t('imported', { count: result.count }));
      onImported();
    } catch (error) {
      setError(t(errorKey(error)));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title={t('settings')} onClose={onClose} size="lg">
      <div className="settings-layout">
        <div className="settings-tabs" role="tablist" aria-label={t('settings')}>
          {(
            [
              ['appearance', PaletteIcon],
              ['data', DatabaseIcon],
              ['account', UserCircleIcon],
            ] as const
          ).map(([name, Icon]) => (
            <button
              key={name}
              id={`settings-tab-${name}`}
              role="tab"
              className={tab === name ? 'active' : ''}
              aria-selected={tab === name}
              aria-controls="settings-panel"
              tabIndex={tab === name ? 0 : -1}
              onClick={() => setTab(name)}
              onKeyDown={(event) => {
                const items = [
                  ...(event.currentTarget.parentElement?.querySelectorAll<HTMLElement>(
                    '[role="tab"]',
                  ) ?? []),
                ];
                moveFocus(event, items, 'both')?.click();
              }}
            >
              <Icon aria-hidden />
              {t(name)}
            </button>
          ))}
        </div>
        <div
          className="settings-content"
          id="settings-panel"
          role="tabpanel"
          aria-labelledby={`settings-tab-${tab}`}
        >
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {tab === 'appearance' && (
            <>
              <h3>{t('appearance')}</h3>
              <div className="theme-options">
                {(
                  [
                    ['light', SunIcon],
                    ['dark', MoonIcon],
                    ['system', DesktopIcon],
                  ] as const
                ).map(([theme, Icon]) => (
                  <button
                    key={theme}
                    className={preferences.theme === theme ? 'active' : ''}
                    aria-pressed={preferences.theme === theme}
                    onClick={() => onPreferences({ theme })}
                  >
                    <Icon />
                    {t(theme)}
                  </button>
                ))}
              </div>
              <label>
                {t('language')}
                <Select
                  label={t('language')}
                  value={preferences.locale}
                  onChange={(value) =>
                    onPreferences({ locale: value === 'it-IT' ? 'it-IT' : 'en-GB' })
                  }
                  options={[
                    {
                      value: 'en-GB',
                      label: t('english'),
                      icon: <img className="flag" src={britain} alt="" />,
                    },
                    {
                      value: 'it-IT',
                      label: t('italian'),
                      icon: <img className="flag" src={italy} alt="" />,
                    },
                  ]}
                />
              </label>
              <section className="settings-section shortcuts-section">
                <h3>{t('shortcuts')}</h3>
                <button type="button" className="button" onClick={onShortcuts}>
                  <KeyboardIcon aria-hidden />
                  {t('showShortcuts')}
                </button>
              </section>
              <section className="settings-section">
                <h3>{t('install')}</h3>
                <p>{t('installHint')}</p>
              </section>
            </>
          )}
          {tab === 'data' && (
            <>
              <h3>{t('data')}</h3>
              <p>{t('exportHint')}</p>
              <a className="button" href="/api/export" download>
                <DownloadSimpleIcon />
                {t('exportWorkspace')}
              </a>
              <section className="settings-section">
                <h3>{t('import')}</h3>
                <p>{t('importHint')}</p>
                <div className="button-row">
                  <button
                    className="button"
                    disabled={busy}
                    onClick={() => fileRef.current?.click()}
                  >
                    <UploadSimpleIcon />
                    {t(busy ? 'loading' : 'import')}
                  </button>
                  <button
                    className="button"
                    disabled={busy}
                    onClick={() => directoryRef.current?.click()}
                  >
                    <FolderOpenIcon />
                    {t('importFolder')}
                  </button>
                </div>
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
              <section className="settings-section">
                <h3>{t('backup')}</h3>
                {backupError ? (
                  <LoadError message={t(backupError)} onRetry={loadBackup} />
                ) : (
                  <p>
                    {backup?.last
                      ? t('lastBackup', {
                          date: new Intl.DateTimeFormat(locale, {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          }).format(new Date(backup.last.completedAt)),
                        })
                      : t('backupNever')}
                  </p>
                )}
                {backup && (
                  <small>
                    {t('backupPolicy', { hours: backup.intervalHours, days: backup.retentionDays })}
                  </small>
                )}
              </section>
            </>
          )}
          {tab === 'account' && (
            <>
              <h3>{t('changePassword')}</h3>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  const data = new FormData(event.currentTarget);
                  const form = event.currentTarget;
                  setBusy(true);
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
                      setSessions(sessions.filter((session) => session.current));
                    })
                    .catch((error: unknown) => setError(t(errorKey(error))))
                    .finally(() => setBusy(false));
                }}
              >
                <label>
                  {t('currentPassword')}
                  <input type="password" name="current" autoComplete="current-password" required />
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
                <button className="button" disabled={busy}>
                  <KeyIcon aria-hidden />
                  {t('changePassword')}
                </button>
              </form>
              <section className="settings-section">
                <h3>{t('sessions')}</h3>
                {sessionsError && <LoadError message={t(sessionsError)} onRetry={loadSessions} />}
                <div className="session-list">
                  {sessions.map((session, index) => (
                    <div key={index}>
                      <strong>{sessionLabel(session)}</strong>
                      <small>
                        {new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
                          new Date(session.createdAt),
                        )}
                      </small>
                    </div>
                  ))}
                </div>
                <button
                  className="button"
                  onClick={() => {
                    void api('/auth/revoke-others', okSchema, { method: 'POST', body: '{}' })
                      .then(() => setSessions(sessions.filter((session) => session.current)))
                      .catch((error: unknown) => setError(t(errorKey(error))));
                  }}
                >
                  <DevicesIcon aria-hidden />
                  {t('revokeOthers')}
                </button>
              </section>
              <section className="settings-section">
                <button className="button danger" onClick={onLogout}>
                  <SignOutIcon />
                  {t('logout')}
                </button>
              </section>
              <p className="settings-about">
                <a
                  href={`${repositoryUrl}/releases/tag/v${appVersion}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  QuickSlate v{appVersion}
                </a>
                {' · '}
                <a href={repositoryUrl} target="_blank" rel="noopener noreferrer">
                  {t('sourceCode')}
                </a>
                {' · '}
                <a href={authorUrl} target="_blank" rel="noopener noreferrer">
                  {t('author')}
                </a>
              </p>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
