import {useEffect, useRef, useState} from 'react';
import Link from '@docusaurus/Link';
import {translate} from '@docusaurus/Translate';
import {Check, Copy, MessageSquarePlus, ThumbsDown, ThumbsUp, Users} from 'lucide-react';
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
  const [shared, setShared] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    };
  }, []);

  function submit(label: 'helpful' | 'broken') {
    setChoice(label);
    const path = typeof window !== 'undefined' ? window.location.pathname : `/start/${docId}`;
    trackSignal({type: 'doc_feedback', path, label});
  }

  async function sharePage() {
    if (typeof window === 'undefined') return;
    const url = window.location.href;
    const path = window.location.pathname;
    const text = `${title} — ${url}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else if (navigator.share) {
        await navigator.share({title, url});
      } else {
        return;
      }
      setShared(true);
      trackSignal({type: 'copy_prompt', path, label: 'share_page'});
      if (resetTimer.current) clearTimeout(resetTimer.current);
      resetTimer.current = setTimeout(() => setShared(false), 2200);
    } catch {
      // Ignore user cancellation or restricted clipboard environments.
    }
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
        <button
          type="button"
          className="doc-feedback__btn"
          onClick={sharePage}
        >
          {shared ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          {shared
            ? translate({id: 'doc.feedback.shared', message: '已复制链接'})
            : translate({id: 'doc.feedback.share', message: '分享链接'})}
        </button>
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
