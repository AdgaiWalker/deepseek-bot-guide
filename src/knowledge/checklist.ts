export function checklistItems(source: string) {
  const items = Array.from(source.matchAll(/^- \[ \]([^\r\n]*)/gm), ([, label]) => label.trim());
  return items.length > 0 && items.every(Boolean) && new Set(items).size === items.length ? items : [];
}
