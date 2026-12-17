import {useEffect} from 'react';
import {translate} from '@docusaurus/Translate';
import {useDoc} from '@docusaurus/plugin-content-docs/client';
import DocContent from '@theme-original/DocItem/Content';
import type {Props} from '@theme/DocItem/Content';
import DocFeedbackBar from '../../../components/DocFeedbackBar';
import {continueAt, readingPoint, takeResume} from '../../../knowledge/reading';
import {observe, setRecord} from '../../../knowledge/records';
import {trackSignal} from '../../../knowledge/telemetry';

export default function Article(props: Props) {
  const {id: doc, title} = useDoc().metadata;
  useEffect(() => {
    trackSignal({type: 'page_view', path: window.location.pathname});
  }, [doc]);
  useEffect(() => {
    const position = takeResume(doc);
    const frame = position ? requestAnimationFrame(() => continueAt(position)) : 0;
    const article = document.querySelector('.theme-doc-markdown');
    let pending = false, timer: number;
    function cancel() {
      window.clearTimeout(timer);
      pending = false;
    }
    const save = () => {
      if (pending && article?.isConnected) setRecord('reading', readingPoint(doc));
      cancel();
    };
    const changed = () => {
      if (window.scrollY < 24 || document.querySelector('dialog[open]')) return;
      pending = true;
      window.clearTimeout(timer);
      timer = window.setTimeout(save, 240);
    };
    const stop = observe(['reading'], cancel);
    document.addEventListener('scroll', changed, {passive: true});
    document.addEventListener('click', save, true);
    window.addEventListener('pagehide', save);
    // Opening an article is itself a reading position. Record it even before
    // the first scroll so "continue reading" (and backup export) has a target;
    // when resuming, keep the saved offset that continueAt() just restored.
    if (!position && article?.isConnected) setRecord('reading', readingPoint(doc));
    return () => {
      cancelAnimationFrame(frame);
      stop();
      document.removeEventListener('scroll', changed);
      document.removeEventListener('click', save, true);
      window.removeEventListener('pagehide', save);
      save();
    };
  }, [doc]);
  return (
    <>
      <DocContent {...props} />
      <DocFeedbackBar docId={doc} title={title} />
      <aside className="doc-license" aria-label={translate({id: 'doc.license.aria', message: '版权与授权声明'})}>
        <p>
          {translate({id: 'doc.license.prefix', message: '本作品采用 '})}
          <a
            href="https://creativecommons.org/licenses/by-nc-sa/4.0/"
            target="_blank"
            rel="license noopener noreferrer">
            CC BY-NC-SA 4.0
          </a>
          {translate({id: 'doc.license.suffix', message: ' 许可协议。'})}
          {translate({
            id: 'doc.license.grant',
            message:
              '附加商业授权：我倡导知识的公开流动，本人在此向所有人免费开放本作品的商业使用授权，只需保留署名与原文出处；如被用于欺诈、冒充原作者或恶意侵权，本人保留终止该商业授权的权利。',
          })}
        </p>
      </aside>
    </>
  );
}
