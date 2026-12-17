import {useState} from 'react';
import Link from '@docusaurus/Link';
import {translate} from '@docusaurus/Translate';
import {Check, MessageSquarePlus, ThumbsDown, ThumbsUp, Users} from 'lucide-react';
import {buildRepoIssueUrl, trackSignal} from '../knowledge/telemetry';

function issueHref(kind: 'broken' | 'request', docId: string, title: string): string {
  const pageUrl = typeof window !== 'undefined' ? window.location.href : `/start/${docId}`;
  if (kind === 'broken') {
    return buildRepoIssueUrl(
      `[反馈] ${title}（${docId}）跑不通或内容过时`,
      `页面：${pageUrl}\n文档 ID：\`${docId}\`\n\n**卡在哪一步 / 实际现象：**\n\n**预期结果：**\n`,
    );
  }
  return buildRepoIssueUrl(
    '[新场景] 希望补充：',
    `来源页面：${pageUrl}\n\n**我想解决的具体任务：**\n\n**目前卡点或已有材料：**\n`,
  );
}

export default function DocFeedbackBar({docId, title}: {docId: string; title: string}) {
  const [choice, setChoice] = useState<'helpful' | 'broken' | null>(null);

  function submit(label: 'helpful' | 'broken') {
    setChoice(label);
    const path = typeof window !== 'undefined' ? window.location.pathname : `/start/${docId}`;
    trackSignal({type: 'doc_feedback', path, label});
  }

  return (
    <aside
      className="doc-feedback"
      aria-label={translate({id: 'doc.feedback.aria', message: '读者反馈与共创入口'})}
    >
      <div className="doc-feedback__left">
        {choice === null ? (
          <>
            <span className="doc-feedback__prompt">
              {translate({id: 'doc.feedback.prompt', message: '这篇能直接用上吗？'})}
            </span>
            <button
              type="button"
              className="doc-feedback__btn"
              onClick={() => submit('helpful')}
            >
              <ThumbsUp size={14} aria-hidden="true" />
              {translate({id: 'doc.feedback.helpful', message: '有用'})}
            </button>
            <button
              type="button"
              className="doc-feedback__btn"
              onClick={() => submit('broken')}
            >
              <ThumbsDown size={14} aria-hidden="true" />
              {translate({id: 'doc.feedback.broken', message: '跑不通'})}
            </button>
          </>
        ) : choice === 'helpful' ? (
          <span className="doc-feedback__done" role="status">
            <Check size={14} aria-hidden="true" />
            {translate({id: 'doc.feedback.thanks', message: '收到，感谢反馈'})}
          </span>
        ) : (
          <span className="doc-feedback__done" role="status">
            {translate({id: 'doc.feedback.brokenHint', message: '已记录。'})}
            <a
              href={issueHref('broken', docId, title)}
              target="_blank"
              rel="noopener noreferrer"
            >
              {translate({id: 'doc.feedback.reportLink', message: '补充卡点细节 →'})}
            </a>
          </span>
        )}
      </div>

      <div className="doc-feedback__right">
        <a
          className="doc-feedback__cta"
          href={issueHref('request', docId, title)}
          target="_blank"
          rel="noopener noreferrer"
        >
          <MessageSquarePlus size={14} aria-hidden="true" />
          {translate({id: 'doc.feedback.request', message: '提新场景 / 共创'})}
        </a>
        <Link className="doc-feedback__cta" to="/about">
          <Users size={14} aria-hidden="true" />
          {translate({id: 'doc.feedback.community', message: '加入探索群'})}
        </Link>
      </div>
    </aside>
  );
}
