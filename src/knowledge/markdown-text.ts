export function mapMarkdownProse(source: string, transform: (prose: string) => string) {
  const parts: string[] = [];
  let fence: string | undefined;
  let start = 0;
  const markers = source.matchAll(/^ {0,3}(`{3,}|~{3,})(.*)$/gm);
  for (const marker of markers) {
    const [line, token, info] = marker;
    if (!fence) {
      if (token.startsWith('`') && info.includes('`')) continue;
      parts.push(transform(source.slice(start, marker.index)));
      start = marker.index;
      fence = token;
    } else if (token.startsWith(fence) && !info.trim()) {
      const end = marker.index + line.length;
      parts.push(source.slice(start, end));
      start = end;
      fence = undefined;
    }
  }
  parts.push(fence ? source.slice(start) : transform(source.slice(start)));
  return parts.join('');
}
