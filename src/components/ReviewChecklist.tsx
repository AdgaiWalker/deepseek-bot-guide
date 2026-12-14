import {useEffect, useRef, useState} from 'react';
import {useDoc} from '@docusaurus/plugin-content-docs/client';
import {translate} from '@docusaurus/Translate';
import useBaseUrl from '@docusaurus/useBaseUrl';
import tasks from '@generated/diybot-knowledge/default/tasks.json';
import {checklistItems} from '../knowledge/checklist';
import {markSection} from '../knowledge/reading';
import {getRecord, observe, setRecord} from '../knowledge/records';
import {useKnowledge} from './useKnowledge';
import styles from './taskTools.module.css';

const checks = checklistItems(tasks['review-checklist']);

export default function ReviewChecklist() {
  const doc = useDoc().metadata.id;
  const file = useBaseUrl('/tasks/review-checklist.md');
  const {checklistVersion: version} = useKnowledge();
  const [selected, setSelected] = useState<number[]>([]);
  const [unsaved, setUnsaved] = useState(false);
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const restore = () => {
      const saved = getRecord('checks');
      setSelected(saved?.version === version ? saved.selected.filter(i => i < checks.length) : []);
      setUnsaved(false);
    };
    restore();
    return observe(['checks', 'remember'], restore);
  }, [version]);

  function update(next: number[]) {
    markSection(doc, 'tools');
    setSelected(next);
    setUnsaved(!setRecord('checks', next.length ? {version, selected: next} : undefined));
  }

  return (
    <div className={styles.tools}>
      <ul className={styles.checklist}>
        {checks.map((label, i) => (
          <li key={label}><label>
            <input ref={i === 0 ? first : undefined} type="checkbox" checked={selected.includes(i)}
              onChange={e => update(e.target.checked ? [...selected, i] : selected.filter(n => n !== i))} />
            <span>{label}</span>
          </label></li>
        ))}
      </ul>
      <div className={styles.progress}>
        <a href={file} download>{translate({message: '下载验收清单'})}</a>
        {selected.length > 0 && <>
          <span role="status" aria-label={translate({message: '核对进度'})}>
            <progress max={checks.length} value={selected.length} aria-hidden="true" />
            {selected.length} / {checks.length}
          </span>
          <button type="button" className="clean-btn" onClick={() => {update([]); first.current?.focus({preventScroll: true});}}>
            {translate({message: '重置'})}
          </button>
        </>}
      </div>
      {unsaved && <p role="status" className={styles.failure}>{translate({message: '无法保存，勾选仅在本页有效。'})}</p>}
    </div>
  );
}
