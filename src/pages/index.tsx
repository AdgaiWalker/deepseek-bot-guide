import React, {useEffect, useRef, useState} from 'react';
import Head from '@docusaurus/Head';
import Link from '@docusaurus/Link';
import {usePluginData} from '@docusaurus/useGlobalData';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Maximize,
  Minimize,
  Volume2,
  VolumeX,
  Menu,
  X,
  ArrowUpRight,
  ArrowLeft,
  Moon,
  Sunset,
} from 'lucide-react';
import type {KnowledgePluginData} from '../knowledge/public';
import {goodloopTree} from '../goodloop-tree';
import {resetSidebarExpansion} from '../sidebar-expansion';
import SearchBar from '../theme/SearchBar';
import {useStory} from '../components/World/useStory';
import type {mountWorld} from '../components/World/scene';
import s from './index.module.css';

const skies = ['晴空原野', '落日海岸', '星夜漫游'];
const directions: Record<string, string> = {
  beginner: '派出第一个任务',
  apprentice: '把任务做成模板',
  expert: '让两个 Bot 协作',
  guide: '从哪儿读起',
};
const hints: Record<string, string> = {
  beginner: '我找差异，你做决定。',
  apprentice: '下次再做，就省事了。',
  expert: '一个干活，一个检查。',
  guide: '先看看沿途有什么。',
};
const routes = goodloopTree.children.flatMap((item) =>
  item.kind === 'section' && item.children ? item.children : [],
);
const trails = [...routes].sort(
  (a, b) => Number(a.id === 'guide') - Number(b.id === 'guide'),
);
const firstTask = trails.find((group) => group.id === 'beginner') ?? trails[0];

export default function Home() {
  const {documentPermalinks} = usePluginData(
    'diybot-knowledge',
  ) as KnowledgePluginData;
  const canvas = useRef<HTMLCanvasElement>(null);
  const world = useRef<ReturnType<typeof mountWorld>>(null);
  const picker = useRef<HTMLDialogElement>(null);
  const header = useRef<HTMLElement>(null);
  const paths = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const story = useStory(world);
  const {sky, atSign, travel, changeSky} = story;
  const [hint, setHint] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [full, setFull] = useState(false);
  const {enabled, toggle, unavailable} = story.sound;
  useEffect(() => {
    let live = true;
    import('../components/World/scene')
      .then(({mountWorld}) => {
        if (live && canvas.current && paths.current)
          world.current = mountWorld(canvas.current, paths.current, setLoaded);
      })
      .catch(() => {
        if (live) setLoaded(false);
      });
    const close = (event: Event) =>
      header.current?.querySelectorAll('details[open]').forEach((d) => {
        if (
          !d.contains(event.target as Node) ||
          (event.target as Element)?.closest?.('a')
        )
          d.removeAttribute('open');
      });
    const update = () => setFull(!!document.fullscreenElement);
    document.addEventListener('click', close);
    document.addEventListener('fullscreenchange', update);
    return () => {
      live = false;
      world.current?.dispose();
      world.current = null;
      document.removeEventListener('click', close);
      document.removeEventListener('fullscreenchange', update);
    };
  }, []);
  useEffect(() => world.current?.change(sky), [sky, loaded]);
  useEffect(() => world.current?.journey(atSign), [atSign, loaded]);
  const changedView = useRef(atSign);
  useEffect(() => {
    setHint('');
    if (changedView.current !== atSign) {
      const next = atSign ? paths.current : stage.current;
      next?.querySelector('a')?.focus({preventScroll: true});
    }
    changedView.current = atSign;
  }, [atSign]);

  function highlight(i: number) {
    world.current?.highlight(i);
    setHint(hints[trails[i]?.id] || '');
  }

  function escape(event: React.KeyboardEvent) {
    if (
      event.key !== 'Escape' ||
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      (event.target as Element).closest('dialog')
    )
      return;
    const menu = header.current?.querySelector('details[open]');
    if (menu) menu.removeAttribute('open');
    else if (full) setFull(false);
    else if (atSign) travel(false);
  }

  function sow(e: React.MouseEvent) {
    const rect = canvas.current!.getBoundingClientRect();
    if (e.detail === 0) {
      story.plant([0.34, 0.49, 0.2][story.count % 3], 0.85);
    } else {
      story.plant(
        (e.clientX - rect.left) / rect.width,
        (e.clientY - rect.top) / rect.height,
      );
    }
  }

  const link = (doc: string, label: string) => (
    <Link
      key={doc}
      to={documentPermalinks[doc]}
      autoAddBaseUrl={false}
      onClick={() => resetSidebarExpansion()}
    >
      {label}
    </Link>
  );
  const github = goodloopTree.children.find((item) => item.kind === 'external');
  const nav = goodloopTree.children.map((item) => {
    if (item.kind === 'home' || item.kind === 'external') return null;
    if (item.kind === 'section' && item.children)
      return (
        <details key={item.title}>
          <summary>
            {item.title}
            <ChevronDown size={16} />
          </summary>
          <div className={s.dropdown}>
            {item.children.map((group) =>
              link(group.pages[0].doc, group.title),
            )}
          </div>
        </details>
      );
    return item.pages && link(item.pages[0].doc, item.title);
  });
  return (
    <main
      id="world"
      className={s.world}
      data-sky={sky}
      data-full={full}
      data-journey={atSign}
      data-ready={loaded}
      onKeyDown={escape}
    >
      <div aria-hidden="true" className={s.sky} />
      <Head>
        <title>Goodloop · 繁琐交给 AI，想象留给你</title>
      </Head>
      <canvas ref={canvas} aria-hidden="true" />
      {loaded && !atSign && (
        <button
          className={s.field}
          aria-label="在草地上种一颗星星"
          onClick={sow}
        />
      )}
      <header ref={header} className={s.header}>
        {atSign ? (
          <button className={s.back} onClick={() => travel(false)}>
            <ArrowLeft size={21} />
            返回原野
          </button>
        ) : (
          <Link className={s.brand} to="/">
            <svg
              width="38"
              height="36"
              viewBox="0 0 19 18"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M8 0h3v3h-1v2h6v2h2v3h1v4h-2v2h-2v1H4v-1H2v-2H0v-4h1V7h2V5h6V3H8z" />
              <path fill="#fffbea" d="M4 6h11v2h1v6h-2v1H5v-1H3V8h1z" />
              <path d="M5 9h9v4H5z" />
              <path fill="#72ecff" d="M6 10h2v2H6zm5 0h2v2h-2z" />
            </svg>
            Goodloop
          </Link>
        )}
        <nav className={s.nav}>{nav}</nav>
        <div className={s.search}>
          <SearchBar />
        </div>
        {github?.kind === 'external' && (
          <a
            aria-label="GitHub"
            className="header-github-link"
            href={github.href}
          />
        )}
        <button
          className={s.mobile}
          aria-label="导航"
          onClick={() => picker.current?.showModal()}
        >
          <Menu />
        </button>
      </header>
      <h1 className={loaded || atSign ? s.hidden : s.title}>Goodloop</h1>
      <div ref={stage} className={s.hero} inert={atSign}>
        <p>繁琐交给 AI，想象留给你</p>
        <Link
          id="explore"
          className={s.play}
          autoAddBaseUrl={false}
          to={documentPermalinks[firstTask.pages[0].doc]}
          aria-controls="destinations"
          aria-expanded={atSign}
          onClick={(e) => {
            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
              e.preventDefault();
              travel(true);
            }
          }}
        >
          <span>
            <i />
            开始探索
          </span>
        </Link>
      </div>
      <nav
        id="destinations"
        ref={paths}
        aria-label="选择探索路线"
        className={s.trails}
        inert={!atSign}
      >
        {trails.map((group, i) => (
          <Link
            key={group.id}
            to={documentPermalinks[group.pages[0].doc]}
            autoAddBaseUrl={false}
            onClick={() => resetSidebarExpansion()}
            onPointerEnter={() => highlight(i)}
            onPointerLeave={() => highlight(-1)}
            onFocus={(e) => {
              if (e.target.matches(':focus-visible')) highlight(i);
            }}
            onBlur={() => highlight(-1)}
          >
            <span>
              {group.title}
              {directions[group.id] && <small>{directions[group.id]}</small>}
            </span>
          </Link>
        ))}
      </nav>
      {loaded && (
        <>
          <button
            className={s.robot}
            aria-label="和机器人打招呼"
            onClick={story.wave}
          />
          <div aria-live="polite" className={s.dialogue}>
            {story.line && (
              <div
                key={story.line}
                className={s.bubble}
                data-intro={story.first}
              >
                <span>{atSign && hint ? hint : story.line}</span>
              </div>
            )}
          </div>
        </>
      )}
      <footer className={s.controls}>
        {sky === 0 ? (
          <svg
            width="30"
            height="30"
            viewBox="0 0 15 15"
            fill="#ffdf47"
            aria-hidden="true"
          >
            <path d="M7 0h1v2H7zM0 7h2v1H0zm13 0h2v1h-2zM7 13h1v2H7zM2 2h2v2H2zm9 0h2v2h-2zM2 11h2v2H2zm9 0h2v2h-2zM5 4h5v1h1v5h-1v1H5v-1H4V5h1z" />
          </svg>
        ) : sky === 1 ? (
          <Sunset />
        ) : (
          <Moon />
        )}
        <button
          aria-label="上一个时段"
          onClick={() => changeSky((sky + 2) % 3)}
        >
          <ChevronLeft />
        </button>
        <strong aria-live="polite">{skies[sky]}</strong>
        <button
          aria-label="下一个时段"
          onClick={() => changeSky((sky + 1) % 3)}
        >
          <ChevronRight />
        </button>
        <button
          style={{marginLeft: 'auto'}}
          aria-label={
            unavailable ? '声音不可用' : enabled ? '关闭环境音' : '开启环境音'
          }
          title={
            unavailable
              ? '声音不可用'
              : enabled
                ? '关闭声音'
                : '开启环境音和 Loop 的声音'
          }
          disabled={unavailable}
          aria-pressed={enabled}
          onClick={toggle}
        >
          {enabled ? <Volume2 /> : <VolumeX />}
        </button>
        <button
          aria-label={full ? '退出全屏' : '全屏'}
          onClick={async () => {
            if (document.fullscreenElement) await document.exitFullscreen();
            else if (full) setFull(false);
            else
              try {
                await document.documentElement.requestFullscreen();
              } catch {
                setFull(true);
              }
          }}
        >
          {full ? <Minimize /> : <Maximize />}
        </button>
      </footer>
      <dialog
        ref={picker}
        id="mobile-menu"
        className={s.picker}
        aria-label="网站导航"
        onClick={(e) => {
          if (e.target === picker.current) picker.current.close();
        }}
      >
        <div>
          <button aria-label="关闭" onClick={() => picker.current?.close()}>
            <X />
          </button>
          <h2>Prompt 手册</h2>
          {routes.map((group, i) => (
            <Link
              key={group.title}
              to={documentPermalinks[group.pages[0].doc]}
              autoAddBaseUrl={false}
              onClick={() => resetSidebarExpansion()}
            >
              <small>0{i + 1}</small>
              {group.title}
              <ArrowUpRight size={18} />
            </Link>
          ))}
          <nav>
            {goodloopTree.children.map(
              (item) =>
                (item.kind === 'section' || item.kind === 'group') &&
                item.pages &&
                link(item.pages[0].doc, item.title),
            )}
          </nav>
        </div>
      </dialog>
    </main>
  );
}
