import {useEffect, useRef, useState, type RefObject} from 'react';
import {translate} from '@docusaurus/Translate';
import Link from '@docusaurus/Link';
import {X} from 'lucide-react';
import {sameVersion} from '../domain/version';
import {getRecord, observe, readRecord, setRecord, type Watch} from '../knowledge/records';
import {compareUpdate, noticeSources, publicUpdate} from '../knowledge/updates';
import {useKnowledge} from './useKnowledge';
import type {mountWorld} from './World/scene';
import s from './preferences.module.css';

const cancel = translate({message: '取消关注'});
const unavailable = translate({message: '浏览器未能保存更改。'});
const statusLabels = {
  same: translate({message: '与关注时的版本一致'}),
  failed: translate({message: '暂时无法检查更新'}),
  unknown: translate({message: '证据不足，待核对'}),
  changed: translate({message: '有会影响配置的更新'}),
};

function useUpdates() {
  const data = useKnowledge();
  const [watch, setWatch] = useState<Watch>();
  const [attempt, setAttempt] = useState(0);
  const [verified, setVerified] = useState<{baseline: string; attempt: number; status: Watch['status']}>();
  const [unsaved, setUnsaved] = useState(false);
  const baseline = watch?.baseline;

  useEffect(() => {
    const sync = () => setWatch(getRecord('watch'));
    sync();
    return observe(['watch'], sync);
  }, []);

  useEffect(() => {
    if (!baseline) {
      setVerified(undefined);
      return;
    }
    let live = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 6000);
    (async () => {
      let status: Watch['status'] = 'failed';
      try {
        const res = await fetch(data.baseUrl + 'knowledge/updates.json', {
          signal: controller.signal, cache: 'no-cache', credentials: 'omit', referrerPolicy: 'no-referrer',
        });
        if (res.ok) status = compareUpdate(await res.json(), publicUpdate(data), {baseline});
      } catch { /* Network error stays distinct from same/unknown. */ }
      finally {window.clearTimeout(timeout);}
      if (!live) return;
      setVerified({baseline, attempt, status});
      let active: Watch | undefined;
      try {
        active = readRecord('watch');
      } catch {
        setUnsaved(true);
        return;
      }
      if (!active || active.baseline !== baseline) return;
      setUnsaved(!setRecord('watch', {
        ...active, status,
        checked: status === 'failed' || status === 'unknown' ? active.checked : Date.now(),
      }));
    })();
    return () => {
      live = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [baseline, data, attempt]);

  const pending = !!baseline && (verified?.baseline !== baseline || verified.attempt !== attempt);
  const status = watch && !pending ? verified?.status : undefined;
  const unread = status === 'changed' && !sameVersion(watch?.read, data.version) && !sameVersion(watch?.ignored, data.version);
  return {
    data, watch, status, pending, unsaved, unread,
    save: (value?: Watch) => {
      const ok = setRecord('watch', value);
      setUnsaved(!ok);
      return ok;
    },
    retry: () => setAttempt(n => n + 1),
  };
}

export function WatchControl() {
  const {data, watch, status, pending, save, unsaved, retry} = useUpdates();
  const summary = pending ? translate({message: '正在检查…'})
    : status ? statusLabels[status] : translate({message: '还未检查'});
  return (
    <div className={s.watch}>
      <button type="button" className="clean-btn" aria-pressed={!!watch}
        onClick={() => save(watch ? undefined : {baseline: data.version})}>
        {watch ? cancel : translate({message: '留意更新'})}
      </button>
      {watch && <span role="status">
        {summary}
        {(status === 'failed' || status === 'unknown') && <>
          {watch.checked && <> · {translate({message: '上次核验'})} {new Date(watch.checked).toLocaleString()}</>}
          <button className="clean-btn" type="button" onClick={retry}>{translate({message: '重试'})}</button>
        </>}
      </span>}
      {unsaved && <span role="status">{unavailable}</span>}
    </div>
  );
}

export function Letter({className, world, loaded}: {
  className: string; world: RefObject<ReturnType<typeof mountWorld>>; loaded: boolean;
}) {
  const {data, watch, unread, unsaved, save} = useUpdates();
  const dialog = useRef<HTMLDialogElement>(null);
  const [opened, setOpened] = useState(false);
  const title = translate({message: '复核 Bot 的配置有变化'});
  const visible = !!watch && (opened || unread);
  useEffect(() => {world.current?.letter(visible);}, [visible, loaded, world]);
  if (!watch || !visible) return null;
  const {release, observations, update, scope, action} = noticeSources(data);
  function close() {
    dialog.current?.close();
    setOpened(false);
  }
  function finish(ignore = false, dismiss = false) {
    const ok = save(ignore ? {...watch!, ignored: data.version} : {...watch!, read: data.version});
    if (ok || dismiss) close();
  }
  const hover = (on: boolean) => world.current?.letter(true, on);
  return <>
    <button type="button" className={className} aria-label={title} aria-haspopup="dialog"
      onPointerEnter={() => hover(true)} onPointerLeave={() => hover(false)}
      onFocus={() => hover(true)} onBlur={() => hover(false)}
      onClick={() => {
        if (document.querySelector('dialog[open]')) return;
        setOpened(true);
        dialog.current?.showModal();
      }} />
    <dialog ref={dialog} aria-label={title} className={`${s.dialog} ${s.letter}`}
      onClose={e => {if (!e.currentTarget.open) setOpened(false);}}
      onCancel={e => {e.preventDefault(); finish(false, true);}}
      onClick={e => {if (e.target === e.currentTarget) finish(false, true);}}>
      <div className={s.panel}>
        <header>
          <h2>{title}</h2>
          <button type="button" className={s.close} aria-label={translate({message: '关闭'})} onClick={() => finish(false, unsaved)}>
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <p>{translate({message: '团队默认预设会影响新建的 Bot。已有 Bot 可能保留原来的选择。'})}</p>
        <p>{translate({message: '创建前确认是否沿用默认。创建后，读回实际预设。'})}</p>
        <Link to={action.href} autoAddBaseUrl={false} className={s.next} onClick={() => finish(false, true)}>{action.title}</Link>
        <details>
          <summary>{data.labels.evidence}</summary>
          <p>{watch.baseline} → {data.version} · {data.engineLabel}</p>
          {[release, ...observations].map(item =>
            <p key={item.id}><a href={item.href} target="_blank" rel="noreferrer">{item.title}</a> · {item.coverage}</p>)}
          {[update, scope].map(item =>
            <p key={item.id}><Link to={item.href} autoAddBaseUrl={false} onClick={() => finish(false, true)}>{item.title}</Link></p>)}
        </details>
        <div className={s.actions}>
          <button type="button" onClick={() => finish(true)}>{translate({message: '忽略这次'})}</button>
          <button type="button" onClick={() => {if (save()) close();}}>{cancel}</button>
        </div>
        {unsaved && <p role="status" className={s.danger}>{unavailable}</p>}
      </div>
    </dialog>
  </>;
}
