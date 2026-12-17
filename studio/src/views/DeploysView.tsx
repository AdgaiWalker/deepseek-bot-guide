import {useEffect, useState} from 'react';
import {ArrowUpRight, CheckCircle2, Clock, ExternalLink, XCircle} from 'lucide-react';
import {studioApi, type StudioRepoState, type TelemetrySummary} from '../api.ts';

function formatShortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function DeploysView({state}: {state: StudioRepoState}) {
  const [signals, setSignals] = useState<TelemetrySummary | null>(null);

  useEffect(() => {
    let active = true;
    studioApi
      .getTelemetrySummary(14)
      .then(data => {
        if (active) setSignals(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const totalFeedback = (signals?.totals.helpful ?? 0) + (signals?.totals.broken ?? 0);
  const helpfulRate = totalFeedback > 0 ? `${Math.round(((signals?.totals.helpful ?? 0) / totalFeedback) * 100)}%` : '—';

  return (
    <section className="studio-canvas stack">
      <div className="row-between" style={{paddingBottom: 12, borderBottom: 'var(--ux-ring-hairline) solid var(--ux-border-subtle)'}}>
        <h1 className="doc-title-path">发布与读者信号</h1>
        <a className="btn ux-btn-squish" href="https://goodloop.si" target="_blank" rel="noreferrer">
          <ExternalLink size={14} aria-hidden="true" />
          goodloop.si
        </a>
      </div>

      {signals ? (
        <div className="stack" style={{gap: 12, paddingBottom: 14, borderBottom: 'var(--ux-ring-hairline) solid var(--ux-border-subtle)'}}>
          <div className="row-between">
            <strong style={{fontSize: 13}}>近 {signals.days} 天读者信号（匿名 · 零 Cookie）</strong>
            <span className="muted ux-tabular" style={{fontSize: 12}}>
              访问 {signals.totals.page_view} · 复制 Prompt {signals.totals.copy_prompt} · 零命中搜索 {signals.totals.search_zero_hit} · 有用率 {helpfulRate}
            </span>
          </div>

          {signals.topZeroHits.length > 0 ? (
            <div className="stack" style={{gap: 4}}>
              <span className="muted" style={{fontSize: 12}}>搜不到但大家在找的词（选题雷达）</span>
              <div className="row" style={{gap: 6}}>
                {signals.topZeroHits.slice(0, 8).map(item => (
                  <span key={item.key} className="editor-pill-btn ux-tabular" style={{cursor: 'default'}}>
                    {item.key} · {item.count}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          {signals.topPrompts.length > 0 ? (
            <div className="stack" style={{gap: 4}}>
              <span className="muted" style={{fontSize: 12}}>高频被复制的 Prompt</span>
              <div className="row" style={{gap: 6}}>
                {signals.topPrompts.slice(0, 6).map(item => (
                  <span key={item.key} className="editor-pill-btn ux-tabular" style={{cursor: 'default'}}>
                    {item.key} · {item.count}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          {signals.pageFeedback.some(f => f.broken > 0) ? (
            <div className="stack" style={{gap: 4}}>
              <span className="muted" style={{fontSize: 12}}>待排查页面（读者点过“跑不通”）</span>
              <div className="row" style={{gap: 6}}>
                {signals.pageFeedback
                  .filter(f => f.broken > 0)
                  .slice(0, 6)
                  .map(item => (
                    <span key={item.path} className="editor-pill-btn ux-tabular" style={{cursor: 'default', color: 'var(--red)'}}>
                      {item.path} · 跑不通 {item.broken} / 有用 {item.helpful}
                    </span>
                  ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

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
