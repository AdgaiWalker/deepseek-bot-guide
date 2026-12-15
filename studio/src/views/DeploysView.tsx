import {ArrowUpRight, CheckCircle2, Clock, ExternalLink, XCircle} from 'lucide-react';
import type {StudioRepoState} from '../api.ts';

function formatShortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function DeploysView({state}: {state: StudioRepoState}) {
  return (
    <section className="studio-canvas stack">
      <div className="row-between" style={{paddingBottom: 12, borderBottom: 'var(--ux-ring-hairline) solid var(--ux-border-subtle)'}}>
        <h1 className="doc-title-path">发布</h1>
        <a className="btn ux-btn-squish" href="https://goodloop.si" target="_blank" rel="noreferrer">
          <ExternalLink size={14} aria-hidden="true" />
          goodloop.si
        </a>
      </div>

      {state.recentRuns.length === 0 ? (
        <p className="muted" style={{padding: '24px 8px'}}>
          暂无构建记录
        </p>
      ) : (
        <div className="list-clean">
          {state.recentRuns.map(run => {
            const isOk = run.conclusion === 'success';
            const isFail = run.conclusion === 'failure';
            return (
              <a
                key={run.id}
                className="list-row"
                href={run.htmlUrl}
                target="_blank"
                rel="noreferrer"
              >
                <div className="row" style={{gap: 10, minWidth: 0, flex: 1}}>
                  {isOk ? (
                    <CheckCircle2 size={16} color="var(--green)" style={{flexShrink: 0}} aria-label="成功" />
                  ) : isFail ? (
                    <XCircle size={16} color="var(--red)" style={{flexShrink: 0}} aria-label="失败" />
                  ) : (
                    <Clock size={16} color="var(--amber)" style={{flexShrink: 0}} aria-label={run.status} />
                  )}
                  <div className="list-row-main">
                    <span className="list-row-title">{run.displayTitle || run.name}</span>
                    <span className="list-row-meta">
                      <span className="list-row-meta-source">{run.name}</span>
                      {run.headSha ? <span className="mono">{run.headSha}</span> : null}
                    </span>
                  </div>
                </div>
                <div className="row muted" style={{gap: 8, flexShrink: 0}}>
                  <span className="mono ux-tabular">{formatShortTime(run.createdAt)}</span>
                  <ArrowUpRight size={14} aria-hidden="true" />
                </div>
              </a>
            );
          })}
        </div>
      )}
    </section>
  );
}
