import {useEffect} from 'react';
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
    </>
  );
}
