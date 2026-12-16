import yaml from 'js-yaml';
import type {Break, Heading, Html, Image, Link, Paragraph, PhrasingContent, Root, Text} from 'mdast';
import {toString as mdastToString} from 'mdast-util-to-string';
import rehypeParse from 'rehype-parse';
import rehypeRemark from 'rehype-remark';
import rehypeSanitize from 'rehype-sanitize';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkStringify from 'remark-stringify';
import {unified} from 'unified';
import {visit} from 'unist-util-visit';
import type {CompileStreamInput, CompileStreamResult, CompileStreamStats} from './types.ts';

const FRONTMATTER_RE = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/;
const JS_YAML_UNSAFE_RE = /!!js\//i;
const VIDEO_EXT_RE = /\.(?:mp4|webm|mov)(?:$|[?#])/i;
const EXTERNAL_URL_RE = /^(?:https?:\/\/|mailto:|#)/i;
const UNSAFE_SCHEME_RE = /^\s*(?:javascript|vbscript|data):/i;
const AUTO_MEDIA_ALT_RE =
  /^(?:image|img|photo|picture|pic|screenshot|screen[\s_-]?shot|screen[\s_-]?recording|cleanshot|snipaste|pixpin|xnip|pasted|clip|untitled|vid|video|movie|recording|dsc|pxl|mvimg|mmexport|wechat|wx|dorazoom|截屏|录屏|屏幕录制|屏幕快照|微信图片|微信视频|未命名|图片|视频)(?:[\s_-].*|\d.*)?$/i;

function normalizeLf(raw: string): string {
  return raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

export function stripSafeYamlFrontmatter(raw: string): {data: Record<string, unknown>; body: string} {
  const normalized = normalizeLf(raw);
  if (/^---[ \t]*(?:js|javascript|coffee)\b/i.test(normalized)) {
    throw new Error('unsafe-frontmatter-engine');
  }
  const m = normalized.match(FRONTMATTER_RE);
  if (!m) return {data: {}, body: normalized};
  const yamlBlock = m[1] ?? '';
  if (JS_YAML_UNSAFE_RE.test(yamlBlock)) {
    throw new Error('unsafe-yaml-tag');
  }
  const loaded = yaml.load(yamlBlock, {schema: yaml.CORE_SCHEMA});
  const data =
    loaded && typeof loaded === 'object' && !Array.isArray(loaded)
      ? (loaded as Record<string, unknown>)
      : {};
  return {data, body: normalized.slice(m[0].length)};
}

function escapeHtmlAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function absolutizeUrl(raw: string, streamOrigin: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('#') || EXTERNAL_URL_RE.test(trimmed)) return trimmed;
  if (UNSAFE_SCHEME_RE.test(trimmed)) return '';
  const base = streamOrigin.replace(/\/+$/, '');
  const clean = trimmed.replace(/^\.\//, '');
  const withSlash = clean.startsWith('/') ? clean : `/${clean}`;
  return `${base}${withSlash.replace(/ /g, '%20')}`;
}

function parseWalkerVideoMediaUrl(rawUrl: string): {
  cleanUrl: string;
  poster?: string;
  width?: number;
  height?: number;
  scale?: number;
} {
  const hashIdx = rawUrl.indexOf('#');
  const cleanUrl = hashIdx >= 0 ? rawUrl.slice(0, hashIdx) : rawUrl;
  const fragment = hashIdx >= 0 ? rawUrl.slice(hashIdx + 1).replace(/\\&/g, '&') : '';
  const params = new URLSearchParams(fragment);
  const w = Number(params.get('w'));
  const h = Number(params.get('h'));
  const s = Number(params.get('s'));
  const poster = params.get('poster') || undefined;
  return {
    cleanUrl,
    ...(poster && /^https?:\/\//i.test(poster) ? {poster} : {}),
    ...(Number.isFinite(w) && w > 0 && w <= 8192 ? {width: Math.round(w)} : {}),
    ...(Number.isFinite(h) && h > 0 && h <= 8192 ? {height: Math.round(h)} : {}),
    ...(Number.isFinite(s) && s >= 20 && s <= 100 ? {scale: Math.round(s)} : {}),
  };
}

function renderVideoHtml(absUrl: string, rawAlt: string): string {
  const meta = parseWalkerVideoMediaUrl(absUrl);
  if (UNSAFE_SCHEME_RE.test(meta.cleanUrl)) return '';
  const attrs: string[] = [
    'controls',
    'playsinline',
    'preload="metadata"',
    `src="${escapeHtmlAttr(meta.cleanUrl)}"`,
  ];
  if (meta.poster) attrs.push(`poster="${escapeHtmlAttr(meta.poster)}"`);
  if (meta.width && meta.height) attrs.push(`width="${meta.width}"`, `height="${meta.height}"`);
  const styleParts = ['max-width:100%', 'height:auto', 'border-radius:10px'];
  if (meta.scale && meta.scale < 100) styleParts.unshift(`width:${meta.scale}%`);
  attrs.push(`style="${styleParts.join(';')}"`);
  const caption = rawAlt.trim() && !AUTO_MEDIA_ALT_RE.test(rawAlt.trim()) ? rawAlt.trim() : '';
  const tag = `<video ${attrs.join(' ')}></video>`;
  return caption ? `${tag}\n\n*${caption}*` : tag;
}

interface SafeExternalVideoEmbed {
  provider: 'Bilibili' | 'YouTube';
  embedUrl: string;
  watchUrl: string;
}

function parseSafeExternalVideoUrl(rawUrl: string): SafeExternalVideoEmbed | null {
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'bilibili.com' || host === 'www.bilibili.com' || host === 'm.bilibili.com') {
    const match = parsed.pathname.match(/^\/video\/(BV[0-9A-Za-z]{10})(?:\/|$)/);
    if (!match?.[1]) return null;
    const bvid = match[1];
    const pRaw = parsed.searchParams.get('p');
    const pageNum = pRaw && /^[1-9]\d{0,3}$/.test(pRaw) ? pRaw : '1';
    return {
      provider: 'Bilibili',
      watchUrl: `https://www.bilibili.com/video/${bvid}${pageNum !== '1' ? `?p=${pageNum}` : ''}`,
      embedUrl: `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(bvid)}&page=${pageNum}&high_quality=1&danmaku=0&autoplay=0`,
    };
  }
  if (host === 'youtu.be' || host === 'youtube.com' || host === 'www.youtube.com' || host === 'm.youtube.com') {
    let vid = '';
    if (host === 'youtu.be') {
      vid = parsed.pathname.replace(/^\/+/, '').split('/')[0] ?? '';
    } else if (parsed.pathname === '/watch') {
      vid = parsed.searchParams.get('v') ?? '';
    } else {
      const m = parsed.pathname.match(/^\/(?:shorts|embed)\/([A-Za-z0-9_-]{11})(?:\/|$)/);
      vid = m?.[1] ?? '';
    }
    if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) return null;
    return {
      provider: 'YouTube',
      watchUrl: `https://www.youtube.com/watch?v=${vid}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${vid}`,
    };
  }
  return null;
}

function renderExternalVideoEmbedHtml(embed: SafeExternalVideoEmbed): string {
  const safeSrc = escapeHtmlAttr(embed.embedUrl);
  const safeTitle = escapeHtmlAttr(`${embed.provider} 视频`);
  return [
    `<div style="position:relative;padding-bottom:56.25%;height:0;overflow:hidden;border-radius:10px;margin:1rem 0"><iframe src="${safeSrc}" title="${safeTitle}" loading="lazy" allowfullscreen referrerpolicy="no-referrer" style="position:absolute;top:0;left:0;width:100%;height:100%;border:0"></iframe></div>`,
    '',
    `[在 ${embed.provider} 观看原视频](${embed.watchUrl})`,
  ].join('\n');
}

function preserveSoftLineBreaks(mdast: Root): void {
  visit(mdast, 'paragraph', (paragraph: Paragraph) => {
    const nextChildren: PhrasingContent[] = [];
    for (const child of paragraph.children) {
      if (child.type === 'text' && child.value.includes('\n')) {
        const parts = child.value.split('\n');
        for (let i = 0; i < parts.length; i += 1) {
          const part = parts[i] ?? '';
          if (part.length > 0) {
            nextChildren.push({type: 'text', value: part});
          }
          if (i < parts.length - 1) {
            nextChildren.push({type: 'break'} as Break);
          }
        }
      } else {
        nextChildren.push(child);
      }
    }
    paragraph.children = nextChildren;
  });
}

function sanitizeHtmlBlock(rawHtml: string): string {
  // Strip script/iframe/object/embed/style blocks and inline event handlers
  let out = rawHtml
    .replace(/<(script|iframe|object|embed|style|form)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|iframe|object|embed|style|input|button)\b[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*(?:javascript|vbscript|data):[^"']*\2/gi, '$1=$2#$2');
  return out.trim();
}

function normalizeUrlForLookup(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = '';
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    return `${parsed.origin.toLowerCase()}${pathname}`;
  } catch {
    return url.trim().replace(/\/+$/, '');
  }
}

/**
 * 6 阶段纯 AST 编译器：将任意上游博客格式（portable-markdown/v1、gfm、html）
 * 确定性地编译为安全的 Goodloop `.md`（绝不输出 `.mdx`）。
 */
export function compileStreamArticleToRiverMd(input: CompileStreamInput): CompileStreamResult {
  const format = input.format ?? 'gfm';
  const streamOrigin = input.streamOrigin.replace(/\/+$/, '');
  const docBase = (input.docBase ?? 'start').replace(/^\/+|\/+$/g, '');
  const warnings: string[] = [];
  const stats: CompileStreamStats = {
    demotedHeadings: 0,
    rewrittenCrossRiverLinks: 0,
    convertedVideos: 0,
    unresolvedLinks: 0,
  };

const DOC_META_STAGES = new Set(['give', 'grow', 'co-create']);
const DOC_META_KINDS = new Set(['prompt', 'tool', 'material', 'problem']);
const DOC_META_STATUSES = new Set(['verified', 'draft', 'testing', 'archived']);

function extractOptionalFrontmatterMeta(data: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof data.stage === 'string' && DOC_META_STAGES.has(data.stage.trim())) {
    out.stage = data.stage.trim();
  }
  if (typeof data.kind === 'string' && DOC_META_KINDS.has(data.kind.trim())) {
    out.kind = data.kind.trim();
  }
  if (typeof data.status === 'string' && DOC_META_STATUSES.has(data.status.trim())) {
    out.status = data.status.trim();
  }
  if (typeof data.tested_on === 'string') {
    const v = data.tested_on.trim();
    if (v && v.length <= 80) out.tested_on = v;
  }
  if (typeof data.cost === 'string') {
    const v = data.cost.trim();
    if (v && v.length <= 80) out.cost = v;
  }
  return out;
}

  // Stage 1: Strip frontmatter & parse to MDAST
  let title = input.title.trim();
  let optionalMeta: Record<string, string> = {};
  let mdast: Root;

  if (format === 'html') {
    const htmlProc = unified()
      .use(rehypeParse, {fragment: true})
      .use(rehypeSanitize)
      .use(rehypeRemark);
    const hast = htmlProc.parse(normalizeLf(input.rawContent));
    mdast = htmlProc.runSync(hast) as Root;
  } else {
    const {data, body} = stripSafeYamlFrontmatter(input.rawContent);
    if (!title && typeof data.title === 'string' && data.title.trim()) {
      title = data.title.trim();
    }
    optionalMeta = extractOptionalFrontmatterMeta(data);
    mdast = unified().use(remarkParse).use(remarkGfm).parse(body) as Root;
  }

  if (!title) title = 'Untitled';

  // Build cross-river lookup map: normalized sourceUrl -> /start/<doc>
  const confluenceByUrl = new Map<string, string>();
  for (const ref of input.riverConfluences ?? []) {
    if (ref.sourceUrl) {
      confluenceByUrl.set(normalizeUrlForLookup(ref.sourceUrl), `/${docBase}/${ref.doc}`);
    }
  }

  // Stage 2: Normalize heading levels (strip duplicate H1 == title; shift remaining H1s down)
  if (mdast.children.length > 0 && mdast.children[0]?.type === 'heading') {
    const first = mdast.children[0] as Heading;
    if (first.depth === 1 && mdastToString(first).trim() === title) {
      mdast.children.shift();
    }
  }
  let hasBodyH1 = false;
  visit(mdast, 'heading', (node: Heading) => {
    if (node.depth === 1) hasBodyH1 = true;
  });
  if (hasBodyH1) {
    visit(mdast, 'heading', (node: Heading) => {
      if (node.depth < 6) {
        node.depth = (node.depth + 1) as Heading['depth'];
        stats.demotedHeadings += 1;
      }
    });
    warnings.push(`正文包含顶层一级标题，已自动降级 ${stats.demotedHeadings} 处标题以保护手册主标题。`);
  }

  // Stage 3 & 4: Absolutize media/links, expand Obsidian wikilinks in text nodes, rewrite cross-river links
  visit(mdast, 'text', (node: Text, index, parent) => {
    if (!parent || index === undefined) return;
    if (!node.value.includes('[[')) return;
    const replaced = node.value
      .replace(/!\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g, (_m, rawTarget: string, rawAlt?: string) => {
        const abs = absolutizeUrl(rawTarget.trim(), streamOrigin);
        return abs ? `![${(rawAlt ?? rawTarget).trim()}](${abs})` : '';
      })
      .replace(/\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g, (_m, rawTarget: string, rawLabel?: string) => {
        const label = (rawLabel ?? rawTarget).trim();
        stats.unresolvedLinks += 1;
        return label;
      });
    node.value = replaced;
  });
  if (stats.unresolvedLinks > 0) {
    warnings.push(`正文中有 ${stats.unresolvedLinks} 处私有 [[双链]] 语法已降级为纯文本。`);
  }

  visit(mdast, 'link', (node: Link) => {
    if (UNSAFE_SCHEME_RE.test(node.url)) {
      node.url = '#';
      return;
    }
    const abs = absolutizeUrl(node.url, streamOrigin);
    if (!abs) return;
    let anchor = '';
    const hashIdx = abs.indexOf('#');
    if (hashIdx >= 0) anchor = abs.slice(hashIdx);
    const crossTarget = confluenceByUrl.get(normalizeUrlForLookup(abs));
    if (crossTarget) {
      node.url = `${crossTarget}${anchor}`;
      stats.rewrittenCrossRiverLinks += 1;
    } else {
      node.url = abs;
    }
  });

  // Stage 5: Sanitize raw HTML & convert Walker video image syntax / clean image URLs
  visit(mdast, 'html', (node: Html) => {
    node.value = sanitizeHtmlBlock(node.value);
  });

  visit(mdast, 'paragraph', (node: Paragraph, index, parent) => {
    if (!parent || index === undefined) return;
    if (node.children.length === 1 && node.children[0]?.type === 'image') {
      const img = node.children[0] as Image;
      const abs = absolutizeUrl(img.url, streamOrigin);
      if (VIDEO_EXT_RE.test(abs)) {
        const htmlValue = renderVideoHtml(abs, img.alt ?? '');
        stats.convertedVideos += 1;
        parent.children[index] = {type: 'html', value: htmlValue};
        return;
      }
    }
    if (node.children.length === 1 && node.children[0]?.type === 'link') {
      const link = node.children[0] as Link;
      const linkText = mdastToString(link).trim();
      const isStandaloneVideoLabel =
        linkText === link.url ||
        /^https?:\/\//i.test(linkText) ||
        /^(?:Bilibili|YouTube|哔哩哔哩)/i.test(linkText);
      const extVideo = isStandaloneVideoLabel ? parseSafeExternalVideoUrl(link.url) : null;
      if (extVideo) {
        stats.convertedVideos += 1;
        parent.children[index] = {type: 'html', value: renderExternalVideoEmbedHtml(extVideo)};
        return;
      }
    }
    if (node.children.length === 1 && node.children[0]?.type === 'text') {
      const text = (node.children[0] as Text).value.trim();
      if (!/\s/.test(text)) {
        const extVideo = parseSafeExternalVideoUrl(text);
        if (extVideo) {
          stats.convertedVideos += 1;
          parent.children[index] = {type: 'html', value: renderExternalVideoEmbedHtml(extVideo)};
          return;
        }
      }
    }
  });

  visit(mdast, 'image', (node: Image) => {
    const abs = absolutizeUrl(node.url, streamOrigin);
    const meta = parseWalkerVideoMediaUrl(abs);
    node.url = meta.cleanUrl;
    if (node.alt && AUTO_MEDIA_ALT_RE.test(node.alt.trim())) {
      node.alt = '';
    }
  });

  preserveSoftLineBreaks(mdast);

  // Stage 6: Stringify to clean pure CommonMark + GFM (.md, NEVER .mdx)
  const compiledBody = unified()
    .use(remarkGfm)
    .use(remarkStringify, {bullet: '-', emphasis: '*', fences: true, listItemIndent: 'one'})
    .stringify(mdast)
    .trim();

  const body = compiledBody ? `# ${title}\n\n${compiledBody}` : `# ${title}`;
  const frontmatterYaml = yaml.dump({title, ...optionalMeta}, {lineWidth: -1, noRefs: true}).trimEnd();
  const markdown = `---\n${frontmatterYaml}\n---\n\n${body}\n`;

  return {title, markdown, body, warnings, stats};
}
