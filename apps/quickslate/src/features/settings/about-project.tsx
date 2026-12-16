import { useI18n } from '../../i18n/context';
import type { MessageKey } from '../../i18n/messages';

declare const __APP_VERSION__: string;
const appVersion = __APP_VERSION__;
const repositoryUrl = 'https://github.com/thisispivi/QuickSlate';

const credits: ReadonlyArray<{ name: string; href: string; use: MessageKey }> = [
  { name: 'Phosphor Icons', href: 'https://phosphoricons.com/', use: 'creditIcons' },
  { name: 'circle-flags', href: 'https://github.com/HatScripts/circle-flags', use: 'creditFlags' },
  { name: 'MDXEditor', href: 'https://mdxeditor.dev/', use: 'creditEditor' },
  { name: 'CodeMirror', href: 'https://codemirror.net/', use: 'creditCode' },
  { name: 'Mermaid', href: 'https://mermaid.js.org/', use: 'creditDiagrams' },
  { name: 'docx', href: 'https://github.com/dolanmiu/docx', use: 'creditWord' },
];

function ExternalLink({ href, label }: { href: string; label: string }) {
  const { t } = useI18n();
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {label}
      <span className="visually-hidden"> {t('opensNewTab')}</span>
    </a>
  );
}

export function AboutProject() {
  const { t } = useI18n();
  return (
    <div className="settings-about">
      <p>{t('madeBy', { name: 'Andrea Piras (Pivi)' })}</p>
      <p>
        <ExternalLink
          href={`${repositoryUrl}/releases/tag/v${appVersion}`}
          label={`QuickSlate v${appVersion}`}
        />
        {' · '}
        <ExternalLink href={repositoryUrl} label={t('sourceCode')} />
        {' · '}
        <ExternalLink href="https://github.com/thisispivi" label={t('githubProfile')} />
        {' · '}
        <ExternalLink href="https://linktree.pivi.dev/" label={t('author')} />
      </p>
      <details>
        <summary>{t('credits')}</summary>
        <ul>
          {credits.map((credit) => (
            <li key={credit.name}>
              <ExternalLink href={credit.href} label={credit.name} />
              {' · '}
              {t(credit.use)}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
