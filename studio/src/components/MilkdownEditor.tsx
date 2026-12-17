import {useEffect, useRef} from 'react';
import {CrepeBuilder} from '@milkdown/crepe/builder';
import {blockEdit} from '@milkdown/crepe/feature/block-edit';
import {codeMirror} from '@milkdown/crepe/feature/code-mirror';
import {cursor} from '@milkdown/crepe/feature/cursor';
import {linkTooltip} from '@milkdown/crepe/feature/link-tooltip';
import {listItem} from '@milkdown/crepe/feature/list-item';
import {placeholder as placeholderFeature} from '@milkdown/crepe/feature/placeholder';
import {table} from '@milkdown/crepe/feature/table';
import {toolbar} from '@milkdown/crepe/feature/toolbar';
import '@milkdown/crepe/theme/common/prosemirror.css';
import '@milkdown/crepe/theme/common/reset.css';
import '@milkdown/crepe/theme/common/block-edit.css';
import '@milkdown/crepe/theme/common/code-mirror.css';
import '@milkdown/crepe/theme/common/cursor.css';
import '@milkdown/crepe/theme/common/link-tooltip.css';
import '@milkdown/crepe/theme/common/list-item.css';
import '@milkdown/crepe/theme/common/placeholder.css';
import '@milkdown/crepe/theme/common/table.css';
import '@milkdown/crepe/theme/common/toolbar.css';
import '@milkdown/crepe/theme/frame.css';
import {editorViewCtx} from '@milkdown/kit/core';
import {TextSelection} from '@milkdown/kit/prose/state';
import type {EditorView} from '@milkdown/kit/prose/view';
import {insert as insertMarkdownMacro, replaceAll} from '@milkdown/kit/utils';
import {normalizeMilkdownMarkdown} from '../lib/milkdown-markdown.ts';

const DEFAULT_PLACEHOLDER = '开始写作，按回车自然分段，输入 / 插入标题、列表、表格或可复制提示词块…';
const PROMPT_ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/></svg>';

const normalizeTrailingNewlines = (s: string) => s.replace(/\r\n?/g, '\n').replace(/\n+$/, '');

function ensureTrailingParagraph(view: EditorView): void {
  const {state} = view;
  const last = state.doc.lastChild;
  if (last && last.type.name === 'paragraph') return;
  const paragraphType = state.schema.nodes.paragraph;
  if (!paragraphType) return;
  const tr = state.tr.insert(state.doc.content.size, paragraphType.create());
  view.dispatch(tr);
}

export function MilkdownEditor({
  value,
  onChange,
  onSave,
  placeholder = DEFAULT_PLACEHOLDER,
  ariaLabel = '文档正文',
}: {
  value: string;
  onChange: (next: string) => void;
  onSave?: () => void;
  placeholder?: string;
  ariaLabel?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const crepeRef = useRef<CrepeBuilder | null>(null);
  const readyRef = useRef(false);
  const syncingExternalRef = useRef(false);
  const valueRef = useRef(value);
  valueRef.current = value;
  const lastEmittedRef = useRef(value);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const ariaLabelRef = useRef(ariaLabel);
  ariaLabelRef.current = ariaLabel;
  const lastCompositionEndRef = useRef<number>(-1);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    let created = false;
    host.innerHTML = '';
    lastEmittedRef.current = valueRef.current;

    const crepe = new CrepeBuilder({
      root: host,
      defaultValue: valueRef.current,
    })
      .addFeature(cursor)
      .addFeature(listItem)
      .addFeature(linkTooltip, {
        inputPlaceholder: '输入或粘贴链接…',
        editButton: '编辑',
        removeButton: '移除',
        confirmButton: '确认',
      })
      .addFeature(blockEdit, {
        buildMenu: builder => {
          builder.addGroup('goodloop', 'Goodloop').addItem('prompt-block', {
            label: '可复制提示词块',
            icon: PROMPT_ICON_SVG,
            onRun: ctx => {
              const view = ctx.get(editorViewCtx);
              const {state, dispatch} = view;
              const {$from} = state.selection;
              dispatch(state.tr.delete($from.start(), $from.pos));
              insertMarkdownMacro(
                '```prompt title="复制到任意 AI 对话框"\n请在这里填写可直接复制的提示词\n```\n',
                false,
              )(ctx);
              view.focus();
            },
          });
        },
      })
      .addFeature(toolbar)
      .addFeature(table)
      .addFeature(codeMirror)
      .addFeature(placeholderFeature, {text: placeholder, mode: 'block'});

    crepe.on(listener => {
      listener
        .mounted(ctx => {
          if (disposed) return;
          try {
            const view = ctx.get(editorViewCtx);
            view.dom.setAttribute('aria-label', ariaLabelRef.current);
            ensureTrailingParagraph(view);
          } catch {
            // ignore unmounted view
          }
        })
        .markdownUpdated((_ctx, markdown) => {
          if (!readyRef.current || syncingExternalRef.current || disposed) return;
          const normalized = normalizeMilkdownMarkdown(markdown);
          if (normalizeTrailingNewlines(normalized) === normalizeTrailingNewlines(lastEmittedRef.current)) {
            return;
          }
          lastEmittedRef.current = normalized;
          onChangeRef.current(normalized);
        });
    });

    void crepe
      .create()
      .then(() => {
        created = true;
        if (disposed) {
          void crepe.destroy().catch(() => undefined);
          return;
        }
        crepeRef.current = crepe;
        readyRef.current = true;
        host.setAttribute('data-editor-ready', 'true');
      })
      .catch(err => {
        if (!disposed) console.error('[MilkdownEditor] init failed:', err);
      });

    return () => {
      disposed = true;
      readyRef.current = false;
      host.removeAttribute('data-editor-ready');
      if (crepeRef.current === crepe) crepeRef.current = null;
      if (created) {
        void crepe.destroy().catch(() => undefined);
      }
    };
  }, [placeholder]);

  useEffect(() => {
    const crepe = crepeRef.current;
    if (!crepe || !readyRef.current) return;
    if (normalizeTrailingNewlines(value) === normalizeTrailingNewlines(lastEmittedRef.current)) return;
    lastEmittedRef.current = value;
    syncingExternalRef.current = true;
    try {
      crepe.editor.action(replaceAll(value, true));
      crepe.editor.action(ctx => {
        ensureTrailingParagraph(ctx.get(editorViewCtx));
      });
    } finally {
      syncingExternalRef.current = false;
    }
  }, [value]);

  return (
    <div
      ref={hostRef}
      className="walker-crepe"
      data-testid="milkdown-editor"
      onMouseDown={e => {
        if (e.button !== 0) return;
        const crepe = crepeRef.current;
        if (!crepe || !readyRef.current) return;
        const target = e.target as HTMLElement | null;
        if (!target) return;
        if (
          target === hostRef.current ||
          target.classList.contains('milkdown') ||
          target.classList.contains('ProseMirror')
        ) {
          crepe.editor.action(ctx => {
            const view = ctx.get(editorViewCtx);
            const lastChildEl = view.dom.lastElementChild;
            if (lastChildEl && e.clientY <= lastChildEl.getBoundingClientRect().bottom) return;
            e.preventDefault();
            ensureTrailingParagraph(view);
            const endSel = TextSelection.atEnd(view.state.doc);
            view.dispatch(view.state.tr.setSelection(endSel).scrollIntoView());
            view.focus();
          });
        }
      }}
      onCompositionEnd={() => {
        lastCompositionEndRef.current = performance.now();
      }}
      onKeyDownCapture={e => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
          e.preventDefault();
          onSaveRef.current?.();
          return;
        }
        if (e.key === 'Enter') {
          const native = e.nativeEvent;
          if (
            native.isComposing ||
            native.keyCode === 229 ||
            (lastCompositionEndRef.current > 0 && performance.now() - lastCompositionEndRef.current < 120)
          ) {
            lastCompositionEndRef.current = -1;
            return;
          }
        }
      }}
    />
  );
}

export default MilkdownEditor;
