import {usePluginData} from '@docusaurus/useGlobalData';
import {type KnowledgeEntry, type PublicKnowledge} from '../knowledge/public';

export default function KnowledgeLinks({entry}: {entry: KnowledgeEntry}) {
  const data = usePluginData('diybot-knowledge') as PublicKnowledge;
  const view = data.entries[entry];
  return (
    <section data-knowledge-object={view.objectId} data-knowledge-relation={view.relationId}>
      <h2>{view.title}</h2>
      <p>适用范围为 DS Bot {data.version} 的{data.engineLabel}。</p>
      <ul>
        {view.links.map(link => <li key={link.id}><a href={link.href}>{link.title}</a></li>)}
        <li><a href={data.caseHref}>案例 Markdown</a></li>
      </ul>
      <h3>按创建方式核对</h3>
      <dl>
        {data.cases.map(row => (
          <div key={row.id} data-knowledge-case={row.id}>
            <dt><strong>{row.condition}</strong></dt>
            <dd>
              {row.next} <a href={row.evidence.href}>{row.evidence.title}</a>
              {row.readbacks.map(source => (
                <span key={source.id}> · <a href={source.href}>{source.title}</a></span>
              ))}
            </dd>
          </div>
        ))}
      </dl>
      <details>
        <summary>证据及覆盖范围</summary>
        <ul>
          {data.evidence.map(source => (
            <li key={source.id}><a href={source.href}>{source.title}</a> · {source.kind}。{source.coverage}</li>
          ))}
        </ul>
      </details>
    </section>
  );
}
