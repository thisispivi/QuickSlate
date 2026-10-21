import { useEffect, useState, useSyncExternalStore } from 'react';
import { CodeMirrorEditor } from '@mdxeditor/editor';
import type { CodeBlockEditorProps } from '@mdxeditor/editor';
import { useI18n } from '../../i18n/context';

const root = document.documentElement;
let queue: Promise<unknown> = Promise.resolve();
let renders = 0;

function subscribeToTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}
const currentTheme = () => root.dataset.theme ?? 'light';

/**
 * Renders Mermaid source to an SVG string coloured from the theme tokens of `source`.
 * Renders run one at a time because Mermaid keeps global configuration. `htmlLabels: false`
 * gives pure SVG text, which can be drawn to a canvas. Rejects when the source is invalid.
 */
export function renderMermaid(
  code: string,
  { source = root, htmlLabels = true }: { source?: Element; htmlLabels?: boolean } = {},
) {
  const run = queue.then(async () => {
    const { default: mermaid } = await import('mermaid');
    const style = getComputedStyle(source);
    const token = (name: string) => style.getPropertyValue(name).trim();
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'base',
      htmlLabels,
      fontFamily: style.fontFamily,
      themeVariables: {
        darkMode: source === root && currentTheme() === 'dark',
        fontSize: '14px',
        background: token('--surface'),
        primaryColor: token('--accent-soft'),
        primaryTextColor: token('--text'),
        primaryBorderColor: token('--accent'),
        secondaryColor: token('--hover'),
        tertiaryColor: token('--surface-subtle'),
        lineColor: token('--muted'),
        textColor: token('--text'),
        clusterBkg: token('--surface-subtle'),
        clusterBorder: token('--line'),
        edgeLabelBackground: token('--surface'),
      },
    });
    await mermaid.parse(code);
    renders += 1;
    return (await mermaid.render(`mermaid-diagram-${renders}`, code)).svg;
  });
  queue = run.catch(() => undefined);
  return run;
}

function MermaidPreview({ code }: { code: string }) {
  const { t } = useI18n();
  const theme = useSyncExternalStore(subscribeToTheme, currentTheme);
  const [result, setResult] = useState<{ svg: string } | { error: true } | null>(null);
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      renderMermaid(code).then(
        (svg) => {
          if (!cancelled) setResult({ svg });
        },
        () => {
          if (!cancelled) setResult({ error: true });
        },
      );
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [code, theme]);
  if (!code.trim()) return null;
  if (result && 'svg' in result)
    return (
      <div
        className="mermaid-preview"
        role="img"
        aria-label={t('diagram')}
        dangerouslySetInnerHTML={{ __html: result.svg }}
      />
    );
  return <p className="mermaid-status">{t(result ? 'diagramError' : 'loading')}</p>;
}

export function MermaidBlock(props: CodeBlockEditorProps) {
  return (
    <div className="mermaid-block">
      <CodeMirrorEditor {...props} />
      <MermaidPreview code={props.code} />
    </div>
  );
}
