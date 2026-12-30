import {
  ArrowUpRightIcon,
  CodeIcon,
  GithubLogoIcon,
  GlobeIcon,
  type Icon,
  UserCircleIcon,
} from '@phosphor-icons/react';
import { useI18n } from '../../i18n/context';
import type { MessageKey } from '../../i18n/messages';

declare const __APP_VERSION__: string;
const appVersion = __APP_VERSION__;
const repositoryUrl = 'https://github.com/thisispivi/QuickSlate';

const links: ReadonlyArray<{ href: string; label: MessageKey; icon: Icon }> = [
  { href: 'https://demo.quickslate.pivi.dev/', label: 'liveDemo', icon: GlobeIcon },
  { href: repositoryUrl, label: 'sourceCode', icon: CodeIcon },
  { href: 'https://github.com/thisispivi', label: 'githubProfile', icon: GithubLogoIcon },
  { href: 'https://linktree.pivi.dev/', label: 'author', icon: UserCircleIcon },
];

const credits: ReadonlyArray<{ name: string; href: string; use: MessageKey }> = [
  { name: 'Phosphor Icons', href: 'https://phosphoricons.com/', use: 'creditIcons' },
  { name: 'circle-flags', href: 'https://github.com/HatScripts/circle-flags', use: 'creditFlags' },
  { name: 'MDXEditor', href: 'https://mdxeditor.dev/', use: 'creditEditor' },
  { name: 'CodeMirror', href: 'https://codemirror.net/', use: 'creditCode' },
  { name: 'Mermaid', href: 'https://mermaid.js.org/', use: 'creditDiagrams' },
  { name: 'docx', href: 'https://github.com/dolanmiu/docx', use: 'creditWord' },
];

function NewTab() {
  const { t } = useI18n();
  return <span className="visually-hidden"> {t('opensNewTab')}</span>;
}

export function AboutProject() {
  const { t } = useI18n();
  return (
    <div className="settings-about">
      <div className="about-hero">
        <img src="/icon.svg" alt="" width="48" height="48" />
        <div>
          <p className="about-name">
            QuickSlate
            <a
              className="about-version"
              href={`${repositoryUrl}/releases/tag/v${appVersion}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              v{appVersion}
              <NewTab />
            </a>
          </p>
          <p className="about-author">
            <img src="/author.png" alt="" width="32" height="32" />
            {t('madeBy', { name: 'Andrea Piras (Pivi)' })}
          </p>
        </div>
      </div>
      <ul className="about-links">
        {links.map(({ href, label, icon: LinkIcon }) => (
          <li key={href}>
            <a href={href} target="_blank" rel="noopener noreferrer">
              <LinkIcon aria-hidden />
              {t(label)}
              <NewTab />
            </a>
          </li>
        ))}
      </ul>
      <a href="/third-party-notices.txt" target="_blank" rel="noopener noreferrer">
        {t('thirdPartyNotices')}
        <NewTab />
      </a>
      <h4>{t('credits')}</h4>
      <ul className="about-credits">
        {credits.map((credit) => (
          <li key={credit.name}>
            <a href={credit.href} target="_blank" rel="noopener noreferrer">
              <span>
                <strong>{credit.name}</strong>
                <small>{t(credit.use)}</small>
              </span>
              <ArrowUpRightIcon aria-hidden />
              <NewTab />
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
