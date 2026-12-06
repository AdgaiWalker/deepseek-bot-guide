import useBaseUrl from '@docusaurus/useBaseUrl';
import tasks from '@generated/diybot-knowledge/default/tasks.json';
import styles from './taskTools.module.css';

const checks = [...tasks['review-checklist'].matchAll(/^- \[ \] (.+)$/gm)].map(([, label]) => label);

export default function ReviewChecklist() {
  const file = useBaseUrl('/tasks/review-checklist.md');

  return (
    <div className={styles.tools}>
      <ul className={styles.checklist}>
        {checks.map(label => (
          <li key={label}>
            <label><input type="checkbox" /> {label}</label>
          </li>
        ))}
      </ul>
      <a href={file} download>下载验收清单</a>
    </div>
  );
}
