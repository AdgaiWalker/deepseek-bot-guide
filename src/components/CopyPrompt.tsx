import {type MouseEvent, useRef, useState} from 'react';
import useBaseUrl from '@docusaurus/useBaseUrl';
import tasks from '@generated/diybot-knowledge/default/tasks.json';
import {promptFeedback} from '../knowledge/clipboard-feedback';
import styles from './taskTools.module.css';

type PromptName = Exclude<keyof typeof tasks, 'review-checklist'>;

export default function CopyPrompt({name, label}: {name: PromptName; label: string}) {
  const prompt = tasks[name];
  const file = useBaseUrl(`/tasks/${name}.md`);
  const details = useRef<HTMLDetailsElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const latestCopy = useRef(0);
  const [status, setStatus] = useState('');

  async function copy(event: MouseEvent<HTMLButtonElement>) {
    const button = event.currentTarget;
    const attempt = ++latestCopy.current;
    button.focus({preventScroll: true});

    let copied = false;
    try {
      await navigator.clipboard.writeText(prompt);
      copied = true;
    } catch {
      // The original remains available when browser clipboard access fails.
    }
    const panel = details.current;
    const field = textarea.current;
    const canSelect = !!(document.hasFocus() && document.activeElement === button && panel && field);
    switch (promptFeedback(attempt === latestCopy.current, button.isConnected, copied, canSelect)) {
      case 'copied':
        setStatus('已复制。到 DS Bot 对话框粘贴即可。');
        break;
      case 'select':
        panel!.open = true;
        field!.focus();
        field!.select();
        setStatus('已选中原文。请用系统复制快捷键复制。');
        break;
      case 'manual':
        setStatus('复制未成功。可在「查看原文」里手动复制。');
        break;
    }
  }

  return (
    <div className={styles.tools}>
      <button id={`${name}-copy`} type="button" className="button button--primary" onClick={copy}>
        复制{label}
      </button>
      <p role="status" className={styles.status}>{status}</p>
      <details ref={details}>
        <summary aria-label={`查看原文（${label}）`}>查看原文</summary>
        <textarea ref={textarea} className={styles.prompt} readOnly value={prompt} aria-label={`${label}原文`} />
        <a href={file}>打开 Markdown 原文</a>
      </details>
    </div>
  );
}
