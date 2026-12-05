import {type MouseEvent, useRef, useState} from 'react';
import useBaseUrl from '@docusaurus/useBaseUrl';
import tasks from '../generated/tasks.json';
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

    try {
      await navigator.clipboard.writeText(prompt);
    } catch {
      if (attempt !== latestCopy.current || !button.isConnected) return;

      const panel = details.current;
      const field = textarea.current;
      if (document.hasFocus() && document.activeElement === button && panel && field) {
        panel.open = true;
        field.focus();
        field.select();
        setStatus('已选中原文。请用系统复制快捷键复制。');
      } else {
        setStatus('复制未成功。可在「查看原文」里手动复制。');
      }
      return;
    }

    if (attempt === latestCopy.current && button.isConnected) {
      setStatus('已复制。到 DS Bot 对话框粘贴即可。');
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
