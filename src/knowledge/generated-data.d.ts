declare module '@generated/diybot-knowledge/default/tasks.json' {
  const tasks: ReturnType<typeof import('../../scripts/prepare-content.mts').prepareTasks>;
  export default tasks;
}

declare module '@generated/diybot-knowledge/default/articles.json' {
  const articles: Record<string, string>;
  export default articles;
}

declare module '@generated/diybot-knowledge/default/content-log.json' {
  const contentLog: import('../domain/content-log').ContentLogEntry[];
  export default contentLog;
}
