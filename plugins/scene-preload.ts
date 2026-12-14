import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import type {LoadContext, Plugin} from '@docusaurus/types';

type Manifest = {origins: Record<string, number[]>; assets: Record<number, {js?: {publicPath: string}[]}>};
type Route = {__comp: string; __context?: {plugin: string}};

// Resolve hashed scene chunks per locale and preload them at the end of <body>,
// strictly after render-blocking CSS finishes so first paint is never delayed.
export default function scenePreload({generatedFilesDir}: LoadContext): Plugin {
  const load = <T,>(name: string): Promise<T> =>
    readFile(join(generatedFilesDir, name + '.json'), 'utf8').then(JSON.parse);
  return {
    name: 'goodloop-scene-preload',
    async postBuild({outDir}) {
      const [{origins, assets}, routes] = await Promise.all([
        load<Manifest>('client-manifest'), load<Record<string, Route>>('routesChunkNames'),
      ]);
      for (const [page, bundle] of [['index', 'goodloop-world'], ['about', 'goodloop-portrait']]) {
        const route = Object.entries(routes).find(([path]) =>
          path.replace(/-[^-]+$/, '').endsWith(page === 'index' ? '/' : '/about'))?.[1];
        const urls = new Set([route?.__comp, route?.__context?.plugin, bundle]
          .flatMap(name => (name ? origins[name] ?? [] : []))
          .flatMap(id => assets[id]?.js?.map(a => a.publicPath) ?? []));
        if (!urls.size) continue;
        const file = join(outDir, page + '.html');
        const files = [...urls].map(encodeURI).join(' ');
        const script = `<script data-scene-files="${files}">
if (!navigator.connection?.saveData) {
  for (const href of document.currentScript.dataset.sceneFiles.split(' ')) {
    if (!performance.getEntriesByName(new URL(href, location.href).href).length) {
      document.head.append(Object.assign(document.createElement('link'), {rel: 'preload', as: 'script', href}));
    }
  }
}
</script>`;
        await writeFile(file, (await readFile(file, 'utf8')).replace('</body>', () => script + '</body>'));
      }
    },
  };
}
