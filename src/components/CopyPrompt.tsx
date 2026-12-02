import {useRef, useState} from 'react';
import useBaseUrl from '@docusaurus/useBaseUrl';
import tasks from '../generated/tasks.json';
import styles from './taskTools.module.css';

type PromptName = 'first-assignment' | 'compare-sources';

export default function CopyPrompt({name, label}: {name: PromptName; label: string}) {
  const prompt = tasks[name];
  const file = useBaseUrl(`/tasks/${name}.md`);
  const details = useRef<HTMLDetailsElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [status, setStatus] = useState('');

  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setStatus('已复制。到 DS Bot 对话框粘贴即可。');
    } catch {
      if (details.current) details.current.open = true;
      textarea.current?.focus();
      textarea.current?.select();
      setStatus('已选中原文。请用系统复制快捷键复制。');
    }
  }

  return (
    <div className={styles.tools}>
      <div className={styles.actions}>
        <button type="button" className="button button--primary" onClick={copy}>{label}</button>
        <a href={file}>Markdown 原文</a>
      </div>
      <p role="status" className={styles.status}>{status}</p>
      <details ref={details}>
        <summary>查看任务原文</summary>
        <textarea ref={textarea} className={styles.prompt} readOnly value={prompt} aria-label={`${label}的原文`} />
      </details>
    </div>
  );
}
