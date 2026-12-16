import type {Heading, Root} from 'mdast';
import {escapeMarkdownHeadingIds, unwrapMdxCodeBlocks} from '@docusaurus/utils';
import {parseFileContentFrontMatter} from '@docusaurus/utils/lib/markdownUtils.js';
import headingModule from '@docusaurus/mdx-loader/lib/remark/headings/index.js';
import {toString} from 'mdast-util-to-string';
import remarkMdx from 'remark-mdx';
import remarkParse from 'remark-parse';
import {unified} from 'unified';
import {visit} from 'unist-util-visit';
import {articleMarkdown} from '../../scripts/article-markdown.mts';
import type {SearchRecord} from '../../src/knowledge/public';
import {buildSearchIndex, createSiteSearch, wordGroups, wordTokens, type SearchCatalog} from '../../src/knowledge/site-search.ts';

// CJS default wrapper under Node's ESM loader.
const headingsPlugin = typeof headingModule === 'function' ? headingModule
  : (headingModule as {default: typeof headingModule}).default;
const markdown = unified().use(remarkParse).use(headingsPlugin, {anchorsMaintainCase: false});
const mdx = markdown().use(remarkMdx);

export function searchText(source: string) {
  return source
    .replace(/<!--[^]*?-->/g, ' ')
    .replace(/^\s*\|(?:\s*:?-{3,}:?\s*\|)+\s*$/gm, ' ')
    .replace(/^\s*\|(.+)\|\s*$/gm, (_, row: string) => row.trim().replace(/\s*\|\s*/g, ' · ') + ' ')
    .replace(/^- \[[ x]\]\s*/gm, '')
    .replace(/!?\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(\*\*|__|~~|`)(.*?)\1/g, '$2')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^[ \t]*(?:#{1,6} |[>+-] |[\x60~]{3,}\S*)/gm, '')
    .replace(/\s+/g, ' ').trim();
}

export async function projectArticle(
  source: string, title: string, href: string, format: 'md' | 'mdx',
  tasks: Record<string, string>, expand: (body: string) => string, config: 'md' | 'mdx' | 'detect' = 'mdx',
) {
  const {content: raw, frontMatter} = parseFileContentFrontMatter(source);
  const content = unwrapMdxCodeBlocks(raw);
  const lines = content.split(/\r?\n/);
  const syntax = frontMatter.format ?? config;
  const processor = (syntax === 'detect' ? format : syntax) === 'mdx' ? mdx : markdown;
  const ast = await processor.run(processor.parse(escapeMarkdownHeadingIds(content)) as Root);
  const headings: Heading[] = [];
  const ids = new Set<string>();
  visit(ast, 'heading', heading => {
    const id = (heading.data as {id?: string} | undefined)?.id;
    if (id && ids.has(id)) throw new Error(`${href} 有重复的正文锚点 #${id}`);
    if (id) ids.add(id);
    headings.push(heading);
  });

  const parents: {level: number; title: string}[] = [];
  const starts = [0];
  const records: Omit<SearchRecord, 'text'>[] = [{href, title}];
  for (const [i, heading] of headings.entries()) {
    const id = (heading.data as {id?: string} | undefined)?.id;
    const section = toString(heading);
    if ((!i && heading.depth === 1) || !id || !section) continue;
    while ((parents.at(-1)?.level ?? 0) >= heading.depth) parents.pop();
    records.push({href: `${href}#${encodeURIComponent(id)}`, title, section, parents: parents.map(p => p.title)});
    starts.push(heading.position!.start.line - 1);
    parents.push({level: heading.depth, title: section});
  }
  const search = records.map((record, i): SearchRecord => ({
    ...record,
    text: searchText(expand(articleMarkdown(lines.slice(starts[i], starts[i + 1]).join('\n'), title, tasks)).split('\n').slice(1).join('\n')),
  }));
  return {markdown: expand(articleMarkdown(content, title, tasks)), search, frontMatter};
}

// Precompute the sorted inverted index plus top exact rankings.
const maxRankings = 48;
export function buildSearchCatalog(records: SearchRecord[]): SearchCatalog {
  const frequency = new Map<string, number>();
  const titles = records.map(r => [r.title, r.section].join(' ')).join('\n').toLowerCase();
  for (const {title, section, text} of records) {
    const phrases = new Set<string>();
    for (const word of wordGroups([title, section, text].join(' ').toLowerCase())) {
      const tokens = wordTokens(word);
      tokens.forEach((token, i) => {
        if (token.length > 1) phrases.add(token);
        if (i && (token.length === 1 || tokens[i - 1].length === 1)) phrases.add(tokens[i - 1] + token);
      });
    }
    for (const term of phrases) frequency.set(term, (frequency.get(term) ?? 0) + 1);
  }
  const index = buildSearchIndex(records);
  const byRecord = new Map(records.map((r, i) => [r, i]));
  const search = createSiteSearch({records, rankings: {}, index});
  const selected = Array.from(frequency)
    .filter(([, count]) => count > 1)
    .flatMap(([term]) => {
      const hits = search(term);
      if (!hits.length || (hits.length < 4 && !titles.includes(term))
        || hits.some(h => h.terms.length !== 1 || h.terms[0] !== term)) return [];
      return [{term, ids: hits.map(({record}) => byRecord.get(record)!)}];
    })
    .sort((a, b) => b.ids.length - a.ids.length || b.term.length - a.term.length)
    .slice(0, maxRankings);
  return {records, rankings: Object.fromEntries(selected.map(({term, ids}) => [term, ids])), index};
}
