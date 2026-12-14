import {useDoc} from '@docusaurus/plugin-content-docs/client';
import {translate} from '@docusaurus/Translate';
import useBaseUrl from '@docusaurus/useBaseUrl';
import tasks from '@generated/diybot-knowledge/default/tasks.json';
import {markSection} from '../knowledge/reading';
import {CopyFallback, useCopy} from './useCopy';
import styles from './taskTools.module.css';

type PromptName = Exclude<keyof typeof tasks, 'review-checklist'>;
const sections: Record<PromptName, string> = {
  'first-assignment': 'assign', 'compare-sources': 'transfer', 'review-handoff': 'review-handoff',
};

export default function CopyPrompt({name, label}: {name: PromptName; label: string}) {
  const prompt = tasks[name];
  const doc = useDoc().metadata.id;
  const file = useBaseUrl(`/tasks/${name}.md`);
  const state = useCopy(() => prompt);
  const template = name === 'compare-sources';
  const idle = template ? translate({message: '复制空白模板'}) : translate({message: '复制{label}'}, {label});
  const success = template ? translate({message: '已复制，填好三处再发送'}) : translate({id: 'Copied', message: '已复制'});
  return (
    <div className={styles.tools}>
      <button id={`${name}-copy`} type="button" className={styles.primary} aria-busy={state.pending}
        data-status={state.status} onClick={e => {markSection(doc, sections[name]); state.copy(e);}}>
        <span aria-hidden="true">{idle}</span>
        <span aria-hidden="true">{success}</span>
        <span aria-live="polite">{state.label ?? (state.status === 'copied' ? success : idle)}</span>
      </button>
      <CopyFallback state={state} defaultValue={prompt}
        summaryLabel={translate({message: '查看原文（{label}）'}, {label})}
        textLabel={translate({message: '{label}原文'}, {label})}>
        <a href={file}>{translate({message: '打开 Markdown 原文'})}</a>
      </CopyFallback>
    </div>
  );
}
