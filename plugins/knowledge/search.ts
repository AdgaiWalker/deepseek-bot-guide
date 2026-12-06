import type {Root, Heading} from 'mdast';
import {escapeMarkdownHeadingIds, unwrapMdxCodeBlocks} from '@docusaurus/utils';
import {parseFileContentFrontMatter} from '@docusaurus/utils/lib/markdownUtils.js';
import {toString} from 'mdast-util-to-string';
import remarkMdx from 'remark-mdx';
import remarkParse from 'remark-parse';
import {unified} from 'unified';
import {visit} from 'unist-util-visit';
import {articleMarkdown} from '../../scripts/article-markdown.mts';
import type {SearchRecord} from '../../src/knowledge/public';

import headingModule from '@docusaurus/mdx-loader/lib/remark/headings/index.js';

// This CommonJS module has one extra default layer with Node's ESM loader.
const headingsPlugin = typeof headingModule === 'function' ? headingModule
  : (headingModule as {default: typeof headingModule}).default;
const markdown = unified().use(remarkParse).use(headingsPlugin, {anchorsMaintainCase: false});
const mdx = markdown().use(remarkMdx);

export function searchText(markdown: string) {
  return markdown.replace(/<!--[^]*?-->/g, ' ')
    .replace(/!?\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(\*\*|__|~~|`)(.*?)\1/g, '$2')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^[ \t]*(?:#{1,6} |[>+-] |[\x60~]{3,}\S*)/gm, '')
    .replace(/\s+/g, ' ').trim();
}

export async function projectArticle(source: string, title: string, href: string, format: 'md' | 'mdx',
  tasks: Record<string, string>, expand: (body: string) => string, config: 'md' | 'mdx' | 'detect' = 'mdx') {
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

  const sections: SearchRecord[] = [];
  const parents: {level: number; title: string}[] = [];
  const starts = [0];
  const records: Omit<SearchRecord, 'text'>[] = [{href, title}];
  for (const [index, heading] of headings.entries()) {
    const id = (heading.data as {id?: string} | undefined)?.id;
    const section = toString(heading);
    if ((!index && heading.depth === 1) || !id || !section) continue;
    while ((parents.at(-1)?.level ?? 0) >= heading.depth) parents.pop();
    records.push({href: `${href}#${encodeURIComponent(id)}`, title, section, parents: parents.map(parent => parent.title)});
    starts.push(heading.position!.start.line - 1);
    parents.push({level: heading.depth, title: section});
  }
  for (const [index, record] of records.entries()) {
    const slice = lines.slice(starts[index], starts[index + 1]).join('\n');
    sections.push({...record, text: searchText(expand(articleMarkdown(slice, title, tasks)).split('\n').slice(1).join('\n'))});
  }
  return {markdown: expand(articleMarkdown(content, title, tasks)), search: sections};
}
