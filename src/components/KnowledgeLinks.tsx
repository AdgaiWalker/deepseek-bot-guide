import s from './taskTools.module.css';
import {translate} from '@docusaurus/Translate';
import {WatchControl} from './UpdateNotice';
import {useKnowledge} from './useKnowledge';
import type {KnowledgeEntry} from '../knowledge/public';

const shortTitles: Record<string, string> = {
  'host-contrast-test': translate({message: '对照测试'}),
  'client-input': translate({message: '创建参数'}),
  'host-warning': translate({message: '回退测试'}),
  'observed-readback-047': translate({message: '上游读回'}),
  'desktop-readback-047': translate({message: 'macOS 读回'}),
};

export default function KnowledgeLinks({entry, collapsed = false}: {entry: KnowledgeEntry; collapsed?: boolean}) {
  const data = useKnowledge();
  const view = data.entries[entry];
  const body = (
    <section data-knowledge-object={view.objectId} data-knowledge-relation={view.relationId}>
      {!collapsed && <h2>{view.title}</h2>}
      <div className={s.scope}>
        <span>{data.labels.scope} · DS Bot {data.version} · {data.engineLabel}</span>
        <WatchControl />
      </div>
      <ul className={s.resources}>
        {view.links.map(link => <li key={link.id}><a href={link.href}>{link.title}</a></li>)}
        <li><a href={data.caseHref}>{data.labels.markdown}</a></li>
      </ul>
      <h3>{data.labels.cases}</h3>
      <dl>
        {data.cases.map(row => (
          <div key={row.id} data-knowledge-case={row.id}>
            <dt><strong>{row.condition}</strong></dt>
            <dd>
              {row.next}
              <span className={s.sources}>
                {[row.evidence, ...row.readbacks].map(source =>
                  <a key={source.id} href={source.href} aria-label={source.title} title={source.title}>
                    {shortTitles[source.id] ?? source.title}
                  </a>)}
              </span>
            </dd>
          </div>
        ))}
      </dl>
      <details>
        <summary>{data.labels.evidence}</summary>
        <ul>
          {data.evidence.map(source => (
            <li key={source.id}><a href={source.href}>{source.title}</a> · {source.kind} · {source.coverage}</li>
          ))}
        </ul>
      </details>
    </section>
  );
  if (!collapsed) return body;
  return (
    <details className={s.collapsedKnowledge}>
      <summary>{view.title}</summary>
      {body}
    </details>
  );
}
