import {ExternalLink} from 'lucide-react';
import type {StudioRepoState} from '../api.ts';

export function DeploysView({state}: {state: StudioRepoState}) {
  return (
    <section className="card stack">
      <div className="row" style={{justifyContent: 'space-between'}}>
        <strong>最近构建与提交记录</strong>
        <a className="btn" href="https://goodloop.si" target="_blank" rel="noreferrer">
          <ExternalLink size={14} />打开 goodloop.si
        </a>
      </div>
      {state.recentRuns.length === 0 ? (
        <p className="muted">暂无最近构建记录。</p>
      ) : (
        <div className="stack" style={{gap: 8}}>
          {state.recentRuns.map(run => (
            <div key={run.id} className="row" style={{justifyContent: 'space-between', padding: '8px 10px', border: '1px solid var(--line)', borderRadius: 8}}>
              <div>
                <strong>{run.name}</strong>
                <div className="muted mono" style={{fontSize: 12}}>{run.createdAt}</div>
              </div>
              <div className="row">
                <span className={`badge ${run.conclusion === 'success' ? 'ok' : run.conclusion === 'failure' ? 'err' : 'warn'}`}>
                  {run.conclusion ?? run.status}
                </span>
                <a className="btn" href={run.htmlUrl} target="_blank" rel="noreferrer">
                  查看
                </a>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
