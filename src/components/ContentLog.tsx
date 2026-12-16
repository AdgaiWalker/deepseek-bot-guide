import Link from '@docusaurus/Link';
import {translate} from '@docusaurus/Translate';
import entries from '@generated/diybot-knowledge/default/content-log.json';
import {groupContentLogByDate} from '../domain/content-log';
import s from './contentLog.module.css';

export default function ContentLog() {
  const groups = groupContentLogByDate(entries);
  const undatedLabel = translate({id: 'contentLog.undated', message: '更早'});

  if (!groups.length) {
    return (
      <section className={s.log} aria-label={translate({id: 'contentLog.aria', message: '文章更新日志'})}>
        <p className={s.empty}>{translate({id: 'contentLog.empty', message: '暂无文章更新记录。'})}</p>
      </section>
    );
  }

  return (
    <section className={s.log} aria-label={translate({id: 'contentLog.aria', message: '文章更新日志'})}>
      {groups.map(group => (
        <div key={group.date || 'undated'} className={s.day}>
          {group.date ? (
            <time className={s.date} dateTime={group.date}>{group.date}</time>
          ) : (
            <span className={s.date}>{undatedLabel}</span>
          )}
          <ol className={s.entries}>
            {group.entries.map(entry => {
              const meta = entry.streamName
                ? `${entry.groupTitle} · ${entry.streamName}`
                : entry.groupTitle;
              return (
                <li key={entry.docId}>
                  <Link to={entry.href} autoAddBaseUrl={false} className={s.entry}>
                    <div className={s.head}>
                      <span className={s.title}>{entry.title}</span>
                      <span className={s.meta}>{meta}</span>
                    </div>
                    {entry.summary ? <p className={s.summary}>{entry.summary}</p> : null}
                  </Link>
                </li>
              );
            })}
          </ol>
        </div>
      ))}
    </section>
  );
}
