import {useRef, type MouseEvent} from 'react';
import {translate} from '@docusaurus/Translate';
import {Check, Copy} from 'lucide-react';
import {trackSignal} from '../knowledge/telemetry';
import {CopyFallback, useCopy} from './useCopy';
import styles from './taskTools.module.css';

export default function PromptBlock({text, title}: {text: string; title?: string | null}) {
  const state = useCopy(() => text);
  const announceCount = useRef(0);
  const copied = state.status === 'copied';
  const Icon = copied ? Check : Copy;
  const heading = title?.trim() || translate({id: 'promptBlock.defaultTitle', message: '可直接复制的提示词'});
  const copiedHint = translate({id: 'promptBlock.copiedHint', message: '已复制，粘贴给任意 AI 工具即可'});

  function handleCopy(event: MouseEvent<HTMLButtonElement>) {
    announceCount.current += 1;
    state.copy(event);
    if (typeof window !== 'undefined') {
      trackSignal({type: 'copy_prompt', path: window.location.pathname, label: heading});
    }
  }

  // Toggle trailing no-break space so VoiceOver re-announces repeated copies.
  const copiedAnnouncement = announceCount.current % 2 === 0 ? `${copiedHint}\u00A0` : copiedHint;

  return (
    <section className={styles.promptBlock} data-prompt-block="" aria-label={heading}>
      <header className={styles.promptHeader}>
        <span className={styles.promptTitle}>{heading}</span>
        <div className={styles.promptActions}>
          <span className={styles.promptStatus} role="status" data-visible={copied ? 'true' : undefined}>
            {copied ? copiedAnnouncement : ''}
          </span>
          <button
            type="button"
            className={styles.promptCopy}
            aria-busy={state.pending}
            data-status={state.status}
            onClick={handleCopy}
          >
            <Icon size={15} aria-hidden="true" />
            {state.label ?? (copied
              ? translate({id: 'Copied', message: '已复制'})
              : translate({id: 'promptBlock.copy', message: '复制提示词'}))}
          </button>
        </div>
      </header>
      <pre className={styles.promptPre}><code>{text}</code></pre>
      <CopyFallback
        state={state}
        hidden={!state.manual}
        textLabel={heading}
      />
    </section>
  );
}
