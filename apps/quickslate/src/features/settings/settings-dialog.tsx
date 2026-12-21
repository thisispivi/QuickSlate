import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  SunIcon,
  MoonIcon,
  DesktopIcon,
  PaletteIcon,
  UserCircleIcon,
  GearSixIcon,
  SidebarSimpleIcon,
  KeyboardIcon,
  ArrowsDownUpIcon,
  ClockCounterClockwiseIcon,
  InfoIcon,
} from '@phosphor-icons/react';
import britain from 'circle-flags/flags/gb.svg';
import italy from 'circle-flags/flags/it.svg';
import { Dialog } from '../../components/dialog';
import { Select } from '../../components/select';
import type { Notify } from '../../components/toast';
import { useMediaQuery } from '../../components/use-media-query';
import { ShortcutEditor } from '../workspace/shortcut-editor';
import { AboutProject } from './about-project';
import { AccountPanel, BackupPanel, TransferPanel } from './settings-panels';
import type { Preferences } from '../../shared/contracts';
import { useI18n } from '../../i18n/context';
import { moveFocus } from '../../components/roving';
import type { MessageKey } from '../../i18n/messages';

const categories = [
  ['general', GearSixIcon],
  ['appearance', PaletteIcon],
  ['sidebar', SidebarSimpleIcon],
  ['shortcuts', KeyboardIcon],
  ['transfer', ArrowsDownUpIcon],
  ['backup', ClockCounterClockwiseIcon],
  ['account', UserCircleIcon],
  ['about', InfoIcon],
] as const;
type Category = (typeof categories)[number][0];
const labels: Record<Category, MessageKey> = {
  general: 'settingsGeneral',
  appearance: 'appearance',
  sidebar: 'settingsSidebar',
  shortcuts: 'shortcuts',
  transfer: 'settingsTransfer',
  backup: 'backup',
  account: 'account',
  about: 'settingsAbout',
};

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="settings-row">
      <div className="settings-row-text">
        <span className="settings-row-label">{label}</span>
        {hint && <small>{hint}</small>}
      </div>
      {children}
    </div>
  );
}

function Switch({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <input
      type="checkbox"
      role="switch"
      className="switch"
      aria-label={label}
      checked={checked}
      onChange={(event) => onChange(event.target.checked)}
    />
  );
}

export function SettingsDialog({
  preferences,
  onPreferences,
  onClose,
  onLogout,
  onImported,
  notify,
}: {
  preferences: Preferences;
  onPreferences: (changes: Partial<Preferences>) => void;
  onClose: () => void;
  onLogout: () => void;
  onImported: () => void;
  notify: Notify;
}) {
  const { t } = useI18n();
  const touch = useMediaQuery('(hover: none) and (pointer: coarse)');
  const [tab, setTab] = useState<Category>('general');
  const shown = categories.filter(([name]) => !(touch && name === 'shortcuts'));
  const current = touch && tab === 'shortcuts' ? 'general' : tab;
  return (
    <Dialog title={t('settings')} onClose={onClose} size="lg">
      <div className="settings-layout">
        <div className="settings-tabs" role="tablist" aria-label={t('settings')}>
          {shown.map(([name, Icon]) => (
            <button
              key={name}
              id={`settings-tab-${name}`}
              role="tab"
              className={current === name ? 'active' : ''}
              aria-selected={current === name}
              aria-controls="settings-panel"
              tabIndex={current === name ? 0 : -1}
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
              {t(labels[name])}
            </button>
          ))}
        </div>
        <div
          key={current}
          className="settings-content"
          id="settings-panel"
          role="tabpanel"
          aria-labelledby={`settings-tab-${current}`}
        >
          <h3>{t(labels[current])}</h3>
          {current === 'general' && (
            <>
              {import.meta.env.MODE === 'demo' && <p>{t('demoLocal')}</p>}
              <Row label={t('language')}>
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
              </Row>
              <Row label={t('editorModeSetting')} hint={t('editorModeHint')}>
                <Select
                  label={t('editorModeSetting')}
                  value={preferences.mode}
                  onChange={(value) =>
                    onPreferences({ mode: value === 'markdown' ? 'markdown' : 'visual' })
                  }
                  options={[
                    { value: 'visual', label: t('visual') },
                    { value: 'markdown', label: t('markdown') },
                  ]}
                />
              </Row>
              <section className="settings-section">
                <h4>{t('install')}</h4>
                <p>{t('installHint')}</p>
              </section>
            </>
          )}
          {current === 'appearance' && (
            <>
              <div className="theme-options" role="group" aria-label={t('themeSetting')}>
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
                    <Icon aria-hidden />
                    {t(theme)}
                  </button>
                ))}
              </div>
              <Row label={t('layout')}>
                <Select
                  label={t('layout')}
                  value={preferences.listLayout}
                  onChange={(value) =>
                    onPreferences({
                      listLayout: value === 'grid' || value === 'details' ? value : 'list',
                    })
                  }
                  options={[
                    { value: 'list', label: t('layoutList') },
                    { value: 'details', label: t('layoutDetails') },
                    { value: 'grid', label: t('layoutGrid') },
                  ]}
                />
              </Row>
              <Row label={t('sortSetting')}>
                <Select
                  label={t('sortSetting')}
                  value={preferences.sort}
                  onChange={(value) =>
                    onPreferences({
                      sort: value === 'created' || value === 'name' ? value : 'modified',
                    })
                  }
                  options={[
                    { value: 'modified', label: t('sortModified') },
                    { value: 'created', label: t('sortCreated') },
                    { value: 'name', label: t('sortName') },
                  ]}
                />
              </Row>
            </>
          )}
          {current === 'sidebar' && (
            <>
              <Row label={t('showNotesInTree')} hint={t('showNotesInTreeHint')}>
                <Switch
                  label={t('showNotesInTree')}
                  checked={preferences.treeNotes}
                  onChange={(treeNotes) => onPreferences({ treeNotes })}
                />
              </Row>
              <Row label={t('tagSortSetting')}>
                <Select
                  label={t('tagSortSetting')}
                  value={preferences.tagSort}
                  onChange={(value) =>
                    onPreferences({ tagSort: value === 'count' ? 'count' : 'name' })
                  }
                  options={[
                    { value: 'name', label: t('sortName') },
                    { value: 'count', label: t('tagSortUse') },
                  ]}
                />
              </Row>
              {!touch && (
                <Row label={t('hideNavigation')} hint={t('compactHint')}>
                  <Switch
                    label={t('hideNavigation')}
                    checked={preferences.sidebarHidden}
                    onChange={(sidebarHidden) => onPreferences({ sidebarHidden })}
                  />
                </Row>
              )}
            </>
          )}
          {current === 'shortcuts' && (
            <ShortcutEditor
              custom={preferences.shortcuts}
              onChange={(shortcuts) => onPreferences({ shortcuts })}
            />
          )}
          {current === 'transfer' && <TransferPanel notify={notify} onImported={onImported} />}
          {current === 'backup' &&
            (import.meta.env.MODE === 'demo' ? <p>{t('demoServerOnly')}</p> : <BackupPanel />)}
          {current === 'account' &&
            (import.meta.env.MODE === 'demo' ? (
              <p>{t('demoServerOnly')}</p>
            ) : (
              <AccountPanel notify={notify} onLogout={onLogout} />
            ))}
          {current === 'about' && <AboutProject />}
        </div>
      </div>
    </Dialog>
  );
}
