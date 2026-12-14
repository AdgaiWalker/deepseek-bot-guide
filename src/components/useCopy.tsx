import {useEffect, useRef, useState, type MouseEvent, type ReactNode} from 'react';
import {translate} from '@docusaurus/Translate';
import {promptFeedback} from '../knowledge/clipboard-feedback';
import styles from './taskTools.module.css';

type Status = 'idle' | 'pending' | 'copied' | 'select' | 'manual';

export function useCopy(read: () => string) {
  const [status, setStatus] = useState<Status>('idle');
  const details = useRef<HTMLDetailsElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const latest = useRef(0);
  const timer = useRef<number>(undefined);

  useEffect(() => () => {
    latest.current++;
    window.clearTimeout(timer.current);
  }, []);

  function copy(event: MouseEvent<HTMLButtonElement>) {
    const button = event.currentTarget;
    const attempt = ++latest.current;
    window.clearTimeout(timer.current);
    button.focus({preventScroll: true});
    setStatus('pending');
    const text = read();

    function finish(copied: boolean) {
      const panel = details.current, field = textarea.current;
      const canSelect = !!(document.hasFocus() && document.activeElement === button && panel && field);
      const result = promptFeedback(latest.current === attempt, button.isConnected, copied, canSelect);
      if (!result) return;
      // A timeout settles this attempt too; late callbacks cannot steal focus.
      latest.current++;
      window.clearTimeout(timer.current);
      setStatus(result);
      if (result === 'copied') timer.current = window.setTimeout(() => setStatus('idle'), 2200);
      else if (panel && field) {
        field.value = text;
        panel.hidden = false;
        if (result === 'select') {
          panel.open = true;
          field.focus();
          field.select();
        }
      }
    }

    timer.current = window.setTimeout(() => finish(false), 3000);
    try {navigator.clipboard.writeText(text).then(() => finish(true), () => finish(false));}
    catch {finish(false);}
  }

  const manual = status === 'manual' || status === 'select';
  const pending = status === 'pending';
  return {
    details, textarea, status, manual, pending, copy,
    message: status === 'select' ? translate({message: '原文已选中，请用系统复制。'})
      : status === 'manual' ? translate({message: '未能确认复制，请手动复制或重试。'}) : '',
    label: pending ? translate({message: '正在复制…'}) : manual ? translate({message: '重新复制'}) : undefined,
  };
}

export function CopyFallback({state, hidden, summaryLabel, textLabel, defaultValue, children}: {
  state: Pick<ReturnType<typeof useCopy>, 'details' | 'textarea' | 'message'>;
  hidden?: boolean; summaryLabel?: string; textLabel: string; defaultValue?: string; children?: ReactNode;
}) {
  return <>
    {state.message && <p className={styles.failure} role="status">{state.message}</p>}
    <details ref={state.details} hidden={hidden}>
      <summary aria-label={summaryLabel}>{translate({message: '查看原文'})}</summary>
      <textarea ref={state.textarea} className={styles.prompt} readOnly defaultValue={defaultValue} aria-label={textLabel} />
      {children}
    </details>
  </>;
}
