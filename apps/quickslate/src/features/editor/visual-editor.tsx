import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import {
  MDXEditor,
  headingsPlugin,
  listsPlugin,
  quotePlugin,
  thematicBreakPlugin,
  markdownShortcutPlugin,
  linkPlugin,
  linkDialogPlugin,
  tablePlugin,
  imagePlugin,
  codeBlockPlugin,
  codeMirrorPlugin,
  toolbarPlugin,
  UndoRedo,
  BoldItalicUnderlineToggles,
  StrikeThroughSupSubToggles,
  BlockTypeSelect,
  ListsToggle,
  CreateLink,
  InsertTable,
  InsertThematicBreak,
  InsertCodeBlock,
  CodeToggle,
  Separator,
} from '@mdxeditor/editor';
import type { MDXEditorMethods } from '@mdxeditor/editor';
import { syntaxHighlighting } from '@codemirror/language';
import { ViewPlugin } from '@codemirror/view';
import type { EditorView } from '@codemirror/view';
import { classHighlighter } from '@lezer/highlight';
import { useI18n } from '../../i18n/context';
import { editorItalian } from '../../i18n/editor-it';
import { MermaidBlock } from './mermaid-block';
import { normaliseEditorMarkdown } from './editor-markdown';
import './visual-editor.css';

function copyButton(label: string, done: string) {
  return ViewPlugin.define((view: EditorView) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'code-copy';
    button.textContent = label;
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', () => {
      void navigator.clipboard.writeText(view.state.doc.toString()).then(() => {
        button.textContent = done;
        setTimeout(() => (button.textContent = label), 1500);
      });
    });
    const toolbar = view.dom.parentElement?.previousElementSibling;
    toolbar?.insertBefore(button, toolbar.lastElementChild);
    return { destroy: () => button.remove() };
  });
}

/**
 * Lets the note panel insert Markdown at the editor's last selection, which survives the
 * focus moving to a dialog or file picker. `insert` returns false when the editor has had
 * no selection yet, so the caller can append instead. `replacing` is text typed right
 * before the caret, such as `[[`, that the insertion replaces.
 */
export interface VisualEditorHandle {
  insert: (markdown: string, replacing?: string) => boolean;
}

export default function VisualEditor({
  handle,
  content,
  onChange,
  onUpload,
  readOnly,
  autoFocus,
  dark,
}: {
  handle: RefObject<VisualEditorHandle | null>;
  content: string;
  onChange: (content: string) => void;
  onUpload: (file: File) => Promise<string>;
  readOnly: boolean;
  autoFocus: boolean;
  dark: boolean;
}) {
  const ref = useRef<MDXEditorMethods>(null);
  const original = useRef(content);
  const lastValue = useRef(content);
  const [error, setError] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const range = useRef<Range | null>(null);
  const track = useCallback(() => {
    const selection = document.getSelection();
    const root = wrapper.current?.querySelector('.prose-editor');
    if (selection?.rangeCount && root?.contains(selection.anchorNode))
      range.current = selection.getRangeAt(0).cloneRange();
  }, []);
  useEffect(() => {
    document.addEventListener('selectionchange', track);
    return () => document.removeEventListener('selectionchange', track);
  }, [track]);
  useEffect(() => {
    handle.current = {
      insert: (markdown, replacing) => {
        const editor = ref.current;
        const saved = range.current;
        const root = wrapper.current?.querySelector<HTMLElement>('.prose-editor');
        if (!editor || !saved || !root?.contains(saved.startContainer)) return false;
        root.focus({ preventScroll: true });
        const node = saved.startContainer;
        const offset = saved.startOffset;
        if (
          replacing &&
          saved.collapsed &&
          node instanceof Text &&
          node.data.slice(offset - replacing.length, offset) === replacing
        )
          saved.setStart(node, offset - replacing.length);
        const selection = document.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(saved);
        setTimeout(() => editor.insertMarkdown(markdown));
        return true;
      },
    };
    return () => {
      handle.current = null;
    };
  }, [handle]);
  const { t, locale } = useI18n();
  const [codeExtensions] = useState(() => [
    syntaxHighlighting(classHighlighter),
    copyButton(t('copyCode'), t('codeCopied')),
  ]);
  useEffect(() => {
    if (lastValue.current !== content) {
      ref.current?.setMarkdown(content);
      lastValue.current = content;
    }
  }, [content]);
  return (
    <div className="visual-editor" ref={wrapper}>
      {error && (
        <p className="editor-warning" role="alert">
          {t('editorError')}
        </p>
      )}
      <MDXEditor
        ref={ref}
        className={dark ? 'dark-theme' : undefined}
        markdown={original.current}
        onChange={(value, initial) => {
          if (!initial && !error) {
            track();
            const markdown = normaliseEditorMarkdown(value);
            lastValue.current = markdown;
            onChange(markdown);
          }
        }}
        onError={() => setError(true)}
        readOnly={readOnly}
        autoFocus={autoFocus}
        suppressHtmlProcessing
        contentEditableClassName="prose-editor"
        placeholder={t('editorPlaceholder')}
        translation={(key, fallback, values) => {
          let result =
            locale === 'it-IT'
              ? (editorItalian[key] ?? fallback)
              : key === 'uploadImage.dialogTitle'
                ? 'Image details'
                : fallback;
          if (values)
            for (const [name, value] of Object.entries(values))
              result = result.replaceAll(`{{${name}}}`, String(value));
          return result;
        }}
        plugins={[
          headingsPlugin(),
          listsPlugin(),
          quotePlugin(),
          thematicBreakPlugin(),
          linkPlugin({ disableAutoLink: false }),
          linkDialogPlugin(),
          tablePlugin(),
          imagePlugin({ imageUploadHandler: onUpload, disableImageResize: true }),
          codeBlockPlugin({
            defaultCodeBlockLanguage: '',
            codeBlockEditorDescriptors: [
              { priority: 10, match: (language) => language === 'mermaid', Editor: MermaidBlock },
            ],
          }),
          codeMirrorPlugin({
            codeMirrorExtensions: codeExtensions,
            codeBlockLanguages: {
              '': t('code'),
              js: 'JavaScript',
              ts: 'TypeScript',
              tsx: 'TSX',
              json: 'JSON',
              css: 'CSS',
              html: 'HTML',
              bash: 'Bash',
              yaml: 'YAML',
              python: 'Python',
              sql: 'SQL',
              mermaid: 'Mermaid',
            },
          }),
          markdownShortcutPlugin(),
          toolbarPlugin({
            toolbarContents: () => (
              <>
                <UndoRedo />
                <Separator />
                <BlockTypeSelect />
                <Separator />
                <BoldItalicUnderlineToggles options={['Bold', 'Italic']} />
                <StrikeThroughSupSubToggles options={['Strikethrough']} />
                <CodeToggle />
                <Separator />
                <ListsToggle options={['bullet', 'number', 'check']} />
                <CreateLink />
                <InsertTable />
                <InsertCodeBlock />
                <InsertThematicBreak />
              </>
            ),
          }),
        ]}
      />
    </div>
  );
}
