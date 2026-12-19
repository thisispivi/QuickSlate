import { useCallback, useEffect, useId, useRef, useState } from 'react';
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
import { rankTags, tagQuery, TagMenu } from './tag-menu';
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
  tagCounts,
}: {
  handle: RefObject<VisualEditorHandle | null>;
  content: string;
  onChange: (content: string) => void;
  onUpload: (file: File) => Promise<string>;
  readOnly: boolean;
  autoFocus: boolean;
  dark: boolean;
  tagCounts: Record<string, number>;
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
  const tagMenuId = useId();
  const [tagMenu, setTagMenu] = useState<{
    query: string;
    active: number;
    x: number;
    y: number;
  } | null>(null);
  const tagOptions = tagMenu ? rankTags(tagMenu.query, tagCounts) : [];
  const caretTag = useCallback(() => {
    const selection = document.getSelection();
    const node = selection?.anchorNode;
    const root = wrapper.current?.querySelector('.prose-editor');
    if (!selection?.isCollapsed || !(node instanceof Text) || !root?.contains(node)) return null;
    if (node.parentElement?.closest('code, pre, a, h1, h2, h3, h4, h5, h6, .cm-editor'))
      return null;
    const offset = selection.anchorOffset;
    const query = tagQuery(node.data.slice(0, offset));
    return query === null ? null : { node, offset, query };
  }, []);
  const pickTag = useCallback(
    (name: string) => {
      const found = caretTag();
      setTagMenu(null);
      if (!found) return;
      const range = document.createRange();
      range.setStart(found.node, found.offset - found.query.length - 1);
      range.setEnd(found.node, found.offset);
      const selection = document.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.execCommand('insertText', false, `#${name} `);
    },
    [caretTag],
  );
  const dismissed = useRef<{ node: Text; start: number; query: string } | null>(null);
  const menuState = useRef({ tagMenu, tagOptions, pickTag });
  menuState.current = { tagMenu, tagOptions, pickTag };
  useEffect(() => {
    const element = wrapper.current;
    if (!element) return;
    const update = () =>
      requestAnimationFrame(() => {
        const found = caretTag();
        const start = found ? found.offset - found.query.length - 1 : 0;
        const skip = dismissed.current;
        if (
          found &&
          skip?.node === found.node &&
          skip.start === start &&
          skip.query === found.query
        )
          return;
        dismissed.current = null;
        if (!found) {
          setTagMenu(null);
          return;
        }
        const range = document.createRange();
        range.setStart(found.node, found.offset - found.query.length - 1);
        range.setEnd(found.node, found.offset - found.query.length);
        const rect = range.getBoundingClientRect();
        setTagMenu((current) => ({
          query: found.query,
          active: current?.query === found.query ? current.active : 0,
          x: rect.left,
          y: rect.bottom + 4,
        }));
      });
    const keyUp = (event: KeyboardEvent) => {
      if (!['ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape'].includes(event.key)) update();
    };
    const keyDown = (event: KeyboardEvent) => {
      const { tagMenu: menu, tagOptions: options, pickTag: pick } = menuState.current;
      if (!menu || !options.length) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setTagMenu({ ...menu, active: (menu.active + step + options.length) % options.length });
      } else if (event.key === 'Enter' || event.key === 'Tab') {
        const option = options[menu.active];
        if (!option) return;
        pick(option.name);
      } else if (event.key === 'Escape') {
        const found = caretTag();
        if (found)
          dismissed.current = {
            node: found.node,
            start: found.offset - found.query.length - 1,
            query: found.query,
          };
        setTagMenu(null);
      } else return;
      event.preventDefault();
      event.stopPropagation();
    };
    const close = () => setTagMenu(null);
    element.addEventListener('input', update);
    element.addEventListener('keyup', keyUp);
    element.addEventListener('click', update);
    element.addEventListener('focusout', close);
    element.addEventListener('keydown', keyDown, { capture: true });
    return () => {
      element.removeEventListener('input', update);
      element.removeEventListener('keyup', keyUp);
      element.removeEventListener('click', update);
      element.removeEventListener('focusout', close);
      element.removeEventListener('keydown', keyDown, { capture: true });
    };
  }, [caretTag]);
  const open = tagMenu !== null && tagOptions.length > 0;
  const active = tagMenu?.active ?? 0;
  useEffect(() => {
    const root = wrapper.current?.querySelector('.prose-editor');
    if (!root) return;
    if (open) {
      root.setAttribute('aria-controls', tagMenuId);
      root.setAttribute('aria-activedescendant', `${tagMenuId}-${active}`);
    } else {
      root.removeAttribute('aria-controls');
      root.removeAttribute('aria-activedescendant');
    }
  }, [open, active, tagMenuId]);
  useEffect(() => {
    const root = wrapper.current;
    if (!root) return;
    const label = (element: Element, name: string) => {
      if (element.getAttribute('aria-label') !== name) element.setAttribute('aria-label', name);
    };
    const apply = () => {
      for (const button of root.querySelectorAll('button[class*="addColumnButton"]'))
        label(button, t('tableAddColumn'));
      for (const button of root.querySelectorAll('button[class*="addRowButton"]'))
        label(button, t('tableAddRow'));
      for (const body of root.querySelectorAll<HTMLTableSectionElement>('table > tbody'))
        [...body.rows].forEach((row, rowIndex) =>
          [...row.cells]
            .filter((cell) => !cell.hasAttribute('data-tool-cell'))
            .forEach((cell, columnIndex) => {
              const editable = cell.querySelector('[contenteditable]');
              if (editable)
                label(editable, t('tableCell', { row: rowIndex + 1, column: columnIndex + 1 }));
            }),
        );
      for (const list of root.querySelectorAll('ul:has(> li[role="checkbox"])'))
        if (list.getAttribute('role') !== 'group') list.setAttribute('role', 'group');
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [t]);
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
      {open && tagMenu && (
        <TagMenu
          id={tagMenuId}
          options={tagOptions}
          active={tagMenu.active}
          x={tagMenu.x}
          y={tagMenu.y}
          onActive={(index) => setTagMenu({ ...tagMenu, active: index })}
          onPick={(option) => pickTag(option.name)}
        />
      )}
    </div>
  );
}
