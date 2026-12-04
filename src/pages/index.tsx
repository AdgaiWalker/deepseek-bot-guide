import Link from '@docusaurus/Link';
import Layout from '@theme/Layout';
import styles from './index.module.css';

export default function Home() {
  return (
    <Layout description="把繁琐的工作交给 Bot，把精力留给探索。">
      <main className={styles.home}>
        <h1 className={styles.heading}>用 Bot 做成一件事</h1>
        <p className={styles.intro}>把繁琐的工作交给 Bot，把精力留给探索。</p>
        <div className={styles.actions}>
          <Link className="button button--primary" to="/start/first-task">
            开始第一课
          </Link>
        </div>
      </main>
    </Layout>
  );
}
