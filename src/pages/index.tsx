import Link from '@docusaurus/Link';
import Layout from '@theme/Layout';
import styles from './index.module.css';

const officialRelease = 'https://github.com/Fei-Craft/DS-Bot/releases/latest';

export default function Home() {
  return (
    <Layout description="从安装 DeepSeek Bot 开始。">
      <main className={styles.home}>
        <h1 className={styles.heading}>
          <span>DeepSeek Bot</span>
          <span>新手指南</span>
        </h1>
        <div className={styles.actions}>
          <a className="button button--primary" href={officialRelease}>
            安装 DS Bot
          </a>
          <Link className="button button--secondary" to="/start/install">
            安装指引
          </Link>
          <Link className="button button--secondary" to="/start/first-task">
            首课框架
          </Link>
        </div>
      </main>
    </Layout>
  );
}
