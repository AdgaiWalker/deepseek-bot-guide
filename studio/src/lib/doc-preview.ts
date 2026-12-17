import DOMPurify from 'dompurify';
import {Marked} from 'marked';
import {stripSafeYamlFrontmatter} from '@stream-river/core';
import {resolveStudioImagePreviewUrl} from '../api.ts';

const DRAFT_KEY_PREFIX = 'goodloop_studio_draft:';

export function readLocalDraft(docId: string): string | null {
  try {
    return window.localStorage.getItem(`${DRAFT_KEY_PREFIX}${docId}`);
  } catch {
    return null;
  }
}

export function writeLocalDraft(docId: string, content: string): void {
  try {
    window.localStorage.setItem(`${DRAFT_KEY_PREFIX}${docId}`, content);
  } catch {
    // ignore quota or privacy mode errors
  }
}

export function clearLocalDraft(docId: string): void {
  try {
    window.localStorage.removeItem(`${DRAFT_KEY_PREFIX}${docId}`);
  } catch {
    // ignore storage errors
  }
}

const PREVIEW_STAGE_LABELS: Record<string, string> = {
  give: '先用上',
  grow: '接着练',
  'co-create': '一起解',
};
const PREVIEW_KIND_LABELS: Record<string, string> = {
  prompt: '可复制提示词',
  tool: '实践工具',
  material: '实践资料',
  problem: '共创议题',
};
const PREVIEW_STATUS_LABELS: Record<string, string> = {
  verified: '已实测',
  draft: '草稿框架',
  testing: '实测中',
  archived: '已归档',
};

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export const previewMarked = new Marked({gfm: true, breaks: true});
previewMarked.use({
  renderer: {
    code({text, lang}) {
      const info = (lang ?? '').trim();
      if (/^prompt(?:\s|$)/.test(info)) {
        const meta = info.slice('prompt'.length).trim();
        const titleMatch = meta.match(/title=(["'])(.*?)\1/);
        const label = titleMatch?.[2]?.trim() || '可直接复制的提示词';
        return `<section class="preview-prompt"><header class="preview-prompt-head"><span>${escapeHtml(label)}</span><span class="preview-prompt-badge">可复制提示词</span></header><pre class="preview-prompt-body"><code>${escapeHtml(text)}</code></pre></section>\n`;
      }
      return false;
    },
    image({href, title, text}) {
      const resolved = resolveStudioImagePreviewUrl(href ?? '');
      const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
      return `<img src="${escapeHtml(resolved)}" alt="${escapeHtml(text ?? '')}"${titleAttr} style="max-width:100%;border-radius:8px;" />`;
    },
  },
});

function buildPreviewMetaHtml(data: Record<string, unknown>): string {
  const items: string[] = [];
  if (typeof data.stage === 'string' && PREVIEW_STAGE_LABELS[data.stage.trim()]) {
    items.push(PREVIEW_STAGE_LABELS[data.stage.trim()]!);
  }
  if (typeof data.kind === 'string' && PREVIEW_KIND_LABELS[data.kind.trim()]) {
    items.push(PREVIEW_KIND_LABELS[data.kind.trim()]!);
  }
  if (typeof data.status === 'string' && PREVIEW_STATUS_LABELS[data.status.trim()]) {
    items.push(PREVIEW_STATUS_LABELS[data.status.trim()]!);
  }
  if (typeof data.cost === 'string' && data.cost.trim() && data.cost.trim().length <= 80) {
    items.push(data.cost.trim());
  }
  if (typeof data.tested_on === 'string' && data.tested_on.trim() && data.tested_on.trim().length <= 80) {
    items.push(data.tested_on.trim());
  }
  if (!items.length) return '';
  return `<p class="preview-meta">${items.map(item => `<span>${escapeHtml(item)}</span>`).join(' · ')}</p>\n`;
}

export function renderDocPreviewHtml(draftText: string): string {
  let data: Record<string, unknown> = {};
  let body = draftText;
  try {
    const parsed = stripSafeYamlFrontmatter(draftText);
    data = parsed.data;
    body = parsed.body;
  } catch {
    body = draftText.replace(/^---[ \t]*\n[\s\S]*?\n---[ \t]*(?:\n|$)/, '');
  }
  const metaHtml = buildPreviewMetaHtml(data);
  const rawHtml = previewMarked.parse(body, {async: false}) as string;
  return DOMPurify.sanitize(`${metaHtml}${rawHtml}`);
}
