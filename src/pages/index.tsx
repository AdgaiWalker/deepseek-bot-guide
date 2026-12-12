import React, {useEffect, useRef, useState} from 'react';
import Head from '@docusaurus/Head';
import Layout from '@theme/Layout';
import Link from '@docusaurus/Link';
import {usePluginData} from '@docusaurus/useGlobalData';
import {
  Maximize,
  Minimize,
  Volume2,
  VolumeX,
  Moon,
  Sunset,
  Sun,
} from 'lucide-react';
import type {KnowledgePluginData} from '../knowledge/public';
import {goodloopTree} from '../goodloop-tree';
import {resetSidebarExpansion} from '../sidebar-expansion';
import {useStory} from '../components/World/useStory';
import type {mountWorld} from '../components/World/scene';
import s from './index.module.css';

const skies = [
  {name: '晴空原野', Icon: Sun},
  {name: '落日海岸', Icon: Sunset},
  {name: '星夜漫游', Icon: Moon},
];
const firstTask = goodloopTree.children
  .flatMap((item) => (item.kind === 'section' ? (item.children ?? []) : []))
  .find((group) => group.id === 'beginner')!.pages[0].doc;

export default function Home() {
  const {documentPermalinks} = usePluginData(
    'diybot-knowledge',
  ) as KnowledgePluginData;
  const canvas = useRef<HTMLCanvasElement>(null);
  const world = useRef<ReturnType<typeof mountWorld>>(null);
  const sign = useRef<HTMLDivElement>(null);
  const story = useStory(world);
  const {sky, changeSky} = story;
  const [grassHint, setGrassHint] = useState(false);
  const hintTimer = useRef<number>(undefined);
  const [view, setView] = useState<'loading' | 'scene' | 'plain'>('loading');
  const loaded = view === 'scene';
  const [full, setFull] = useState(false);
  const {enabled, toggle, unavailable} = story.sound;
  const ambienceLabel = unavailable
    ? '环境音不可用'
    : enabled
      ? '关闭环境音'
      : '开启环境音';
  const line =
    story.line || (grassHint && !story.count ? '在这儿种颗星星？' : '');
  const lampAction = sky === 2 ? '回到白天' : '点亮灯塔';

  function hintGrass(enter: boolean) {
    window.clearTimeout(hintTimer.current);
    setGrassHint(false);
    if (enter && !story.count) {
      hintTimer.current = window.setTimeout(() => {
        setGrassHint(true);
        hintTimer.current = window.setTimeout(() => setGrassHint(false), 2300);
      }, 650);
    }
  }

  useEffect(() => {
    let live = true;
    import('../components/World/scene')
      .then(({mountWorld}) => {
        if (!live || !canvas.current || !sign.current) return;
        world.current = mountWorld(canvas.current, sign.current, (ok) => {
          setView(ok ? 'scene' : 'plain');
        });
        if (!world.current) setView('plain');
      })
      .catch(() => {
        if (live) setView('plain');
      });
    const escape = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        !event.isComposing
      )
        setFull(false);
    };
    const update = () => setFull(!!document.fullscreenElement);
    document.addEventListener('keydown', escape);
    document.addEventListener('fullscreenchange', update);
    return () => {
      live = false;
      window.clearTimeout(hintTimer.current);
      world.current?.dispose();
      world.current = null;
      document.removeEventListener('keydown', escape);
      document.removeEventListener('fullscreenchange', update);
    };
  }, []);
  useEffect(() => world.current?.change(sky), [sky, loaded]);

  function sow(e: React.MouseEvent) {
    const rect = canvas.current!.getBoundingClientRect();
    if (e.detail === 0) story.plant([0.34, 0.49, 0.2][story.count % 3], 0.85);
    else
      story.plant(
        (e.clientX - rect.left) / rect.width,
        (e.clientY - rect.top) / rect.height,
      );
  }

  return (
    <Layout noFooter wrapperClassName={s.page}>
      <main
        id="world"
        className={s.world}
        data-sky={sky}
        data-full={full}
        data-ready={loaded}
        data-plain={view === 'plain'}
      >
        <div aria-hidden="true" className={s.sky} />
        <Head>
          <title>Goodloop · 繁琐交给 AI，想象留给你</title>
        </Head>
        <canvas ref={canvas} aria-hidden="true" />
        <h1 className={loaded ? s.hidden : s.title}>Goodloop</h1>
        <p className={s.slogan}>繁琐交给 AI，想象留给你</p>
        <div ref={sign} className={s.sign}>
          <Link
            id="explore"
            to={documentPermalinks[firstTask]}
            autoAddBaseUrl={false}
            onClick={resetSidebarExpansion}
          >
            <span>探索</span>
          </Link>
        </div>
        {loaded && (
          <>
            <button
              className={s.beacon}
              aria-label={lampAction}
              title={lampAction}
              onPointerEnter={() => world.current?.light(true)}
              onPointerLeave={() => world.current?.light(false)}
              onFocus={() => world.current?.light(true)}
              onBlur={() => world.current?.light(false)}
              onClick={() => changeSky(sky === 2 ? 0 : 2)}
            />
            <button
              className={s.robot}
              aria-label="和机器人打招呼"
              onClick={story.wave}
            />
            <button
              className={s.field}
              aria-label="在草地上种一颗星星"
              onClick={sow}
              onPointerEnter={(e) => hintGrass(e.pointerType === 'mouse')}
              onPointerLeave={() => hintGrass(false)}
              onFocus={(e) => hintGrass(e.target.matches(':focus-visible'))}
              onBlur={() => hintGrass(false)}
            />
            <div aria-live="polite" className={s.dialogue}>
              {line && (
                <div key={line} className={s.bubble}>
                  <span>{line}</span>
                </div>
              )}
            </div>
          </>
        )}
        <footer className={s.controls}>
          <div role="group" aria-label="时段" className={s.times}>
            {skies.map(({Icon, name}, i) => (
              <button
                key={name}
                title={name}
                aria-label={name}
                aria-pressed={sky === i}
                onClick={() => changeSky(i)}
              >
                <Icon />
              </button>
            ))}
          </div>
          <button
            style={{marginLeft: 'auto'}}
            aria-label={ambienceLabel}
            title={ambienceLabel}
            disabled={unavailable}
            aria-pressed={enabled}
            onClick={toggle}
          >
            {enabled ? <Volume2 /> : <VolumeX />}
          </button>
          <button
            aria-label={full ? '退出全屏' : '全屏'}
            title={full ? '退出全屏' : '全屏'}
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
      </main>
    </Layout>
  );
}
