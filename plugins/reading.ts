import type {LoadContext, Plugin} from '@docusaurus/types';
import {skyForHour} from '../src/domain/landscape.ts';

export default function reading(context: LoadContext): Plugin {
  return {
    name: 'goodloop-reading',
    configureWebpack(config) {
      return config.cache && typeof config.cache === 'object' && config.cache.type === 'filesystem'
        ? {cache: {type: 'filesystem', buildDependencies: {reading: [__filename]}}} : {};
    },
    configurePostCss(options) {
      // Narrow Docusaurus's two transition:all theme rules to opacity and transform.
      options.plugins.push({
        postcssPlugin: 'goodloop-theme-motion',
        Declaration: {
          transition(rule: {value: string; parent?: {selector?: string}}) {
            if (!/\.(backToTopButton|copyButtonIcon|copyButtonSuccessIcon)\b/.test(rule.parent?.selector ?? '')
              || !rule.value.startsWith('all ')) return;
            const timing = rule.value.slice(4);
            rule.value = `opacity ${timing}, transform ${timing}`;
          },
        },
      });
      return options;
    },
    injectHtmlTags() {
      // Paint the current sky before the async Three chunk arrives and honor saved locale on root visits.
      const hours = Array.from({length: 24}, (_, h) => skyForHour(h));
      const bases = Object.fromEntries(Object.entries(context.i18n?.localeConfigs ?? {}).map(([k, v]) => [k, v.baseUrl]));
      return {headTags: [{tagName: 'script', innerHTML: `(function(){
        var el=document.documentElement,sky=${JSON.stringify(hours)}[new Date().getHours()];
        try{var c=JSON.parse(sessionStorage.getItem('goodloop.v1.sky'));if(Number.isInteger(c)&&c>=0&&c<=4)sky=c;}catch(e){}
        el.dataset.initialSky=sky;
        try{
          if(localStorage.getItem('goodloop.v1.quiet')==='true')el.setAttribute('data-quiet','');
          var l=${JSON.stringify(bases)},g=JSON.parse(localStorage.getItem('goodloop.v1.locale'));
          if(location.pathname==='/'&&!location.hash&&!location.search&&!document.referrer&&Object.prototype.hasOwnProperty.call(l,g)&&l[g]&&l[g]!=='/')
            location.replace(l[g]);
        }catch(e){}
      })();`}]};
    },
  };
}
