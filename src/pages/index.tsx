import {useEffect, useRef, useState} from 'react';
import Head from '@docusaurus/Head';
import Link from '@docusaurus/Link';
import {translate} from '@docusaurus/Translate';
import Layout from '@theme/Layout';
import {Clock3, Maximize, Minimize, Moon, MoonStar, Sun, Sunrise, Sunset, Volume2, VolumeX} from 'lucide-react';
import {Letter} from '../components/UpdateNotice';
import {useKnowledge} from '../components/useKnowledge';
import type {mountWorld} from '../components/World/scene';
import {useStory} from '../components/World/useStory';
import {atNight, dawn, day, dusk, midnight, stars} from '../domain/landscape';
import {firstLesson} from '../handbook-navigation';
import {requestResume} from '../knowledge/reading';
import {getRecord, observe, type Bookmark} from '../knowledge/records';
import {resetSidebarExpansion} from '../sidebar-expansion';
import s from './index.module.css';

const tagline = translate({message: '繁琐交给 AI，想象留给你'});
const skies = [
  {name: translate({message: '跟随时间'}), Icon: Clock3, id: undefined},
  {name: translate({message: '晨曦薄雾'}), Icon: Sunrise, id: dawn},
  {name: translate({message: '晴空原野'}), Icon: Sun, id: day},
  {name: translate({message: '落日海岸'}), Icon: Sunset, id: dusk},
  {name: translate({message: '星夜漫游'}), Icon: MoonStar, id: stars},
  {name: translate({message: '深夜月光'}), Icon: Moon, id: midnight},
];
const firstTask = firstLesson();

const focusHover = (fn: (active: boolean) => void) => ({
  onPointerEnter: () => fn(true), onPointerLeave: () => fn(false),
  onFocus: () => fn(true), onBlur: () => fn(false),
});
const hintHover = (fn: (active: boolean) => void) => ({
  onPointerEnter: (e: React.PointerEvent) => fn(e.pointerType === 'mouse'),
  onPointerLeave: () => fn(false),
  onFocus: (e: React.FocusEvent) => fn(e.target.matches(':focus-visible')),
  onBlur: () => fn(false),
});

function ResumeLink() {
  const {outline, documentPermalinks} = useKnowledge();
  const [position, setPosition] = useState<Bookmark>();
  useEffect(() => {
    const read = () => setPosition(getRecord('reading'));
    read();
    return observe(['reading', 'remember'], read);
  }, []);
  if (!position || !Object.hasOwn(outline, position.doc)) return null;
  const sections = outline[position.doc];
  const anchor = Object.hasOwn(sections, position.anchor) ? position.anchor : '';
  const href = documentPermalinks[position.doc] + (anchor ? '#' + encodeURIComponent(anchor) : '');
  return (
    <Link id="resume" className={s.resume} to={href} autoAddBaseUrl={false}
      onClick={e => {if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && !e.button) requestResume({...position, anchor});}}>
      <span>{translate({message: '继续阅读'})}</span>
      <strong>{sections[anchor]}</strong>
    </Link>
  );
}

export default function Home() {
  const {documentPermalinks} = useKnowledge();
  const canvas = useRef<HTMLCanvasElement>(null);
  const world = useRef<ReturnType<typeof mountWorld>>(null);
  const sign = useRef<HTMLDivElement>(null);
  const story = useStory(world);
  const {sky, changeSky, sound: {enabled, preferred, toggle, unavailable}} = story;
  const [windHint, setWindHint] = useState(false);
  const [grassHint, setGrassHint] = useState(false);
  const hintTimer = useRef<number>(undefined);
  const [view, setView] = useState<'loading' | 'scene' | 'plain'>('loading');
  const loaded = view === 'scene';
  const [full, setFull] = useState(false);
  const immersive = useRef(false);

  const ambienceLabel = unavailable ? translate({message: '环境音不可用'})
    : enabled ? translate({message: '关闭环境音'})
    : preferred ? translate({message: '恢复环境音'}) : translate({message: '开启环境音'});
  const line = story.line || (windHint ? ambienceLabel : grassHint && !story.count ? translate({message: '在这儿种颗星星？'}) : '');
  const orbAction = atNight(sky) || sky === dusk ? translate({message: '回到白天'}) : translate({message: '落日海岸'});
  const lampAction = atNight(sky) ? translate({message: '回到白天'}) : translate({message: '点亮灯塔'});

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
    import(/* webpackChunkName: "goodloop-world" */ '../components/World/scene')
      .then(({mountWorld}) => {
        if (!live || !canvas.current || !sign.current) return;
        world.current = mountWorld(canvas.current, sign.current, ok => setView(ok ? 'scene' : 'plain'));
        if (!world.current) setView('plain');
      })
      .catch(() => {if (live) setView('plain');});
    const escape = (e: KeyboardEvent) => {if (e.key === 'Escape' && !e.defaultPrevented && !e.isComposing) setFull(false);};
    const update = () => setFull(immersive.current = document.fullscreenElement === document.documentElement);
    document.addEventListener('keydown', escape);
    document.addEventListener('fullscreenchange', update);
    return () => {
      live = false;
      window.clearTimeout(hintTimer.current);
      world.current?.dispose();
      world.current = null;
      document.removeEventListener('keydown', escape);
      document.removeEventListener('fullscreenchange', update);
      if (immersive.current && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    };
  }, []);

  useEffect(() => world.current?.change(sky), [sky, loaded]);
  useEffect(() => {world.current?.wind(enabled || windHint);}, [enabled, windHint, loaded]);

  function sow(e: React.MouseEvent) {
    const rect = canvas.current!.getBoundingClientRect();
    if (e.detail === 0) story.plant([0.34, 0.49, 0.2][story.count % 3], 0.85);
    else story.plant((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
  }

  async function toggleFull() {
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => setFull(!!document.fullscreenElement));
    else if (full) setFull(false);
    else await document.documentElement.requestFullscreen().catch(() => setFull(true));
  }

  return (
    <Layout noFooter description={tagline} wrapperClassName={s.page}>
      <main id="world" className={s.world} data-sky={sky} data-auto={story.auto} onClickCapture={story.rememberVisit}
        data-full={full} data-ready={loaded} data-view={view} data-plain={view === 'plain'}>
        <div aria-hidden="true" className={s.sky} />
        <Head><title>Goodloop · {tagline}</title></Head>
        <canvas ref={canvas} aria-hidden="true" />
        <h1 className={loaded ? s.hidden : s.title}>Goodloop</h1>
        <p className={s.slogan}>{tagline}</p>
        <div ref={sign} className={s.sign}>
          <Link id="explore" to={documentPermalinks[firstTask]} autoAddBaseUrl={false}
            {...focusHover(on => world.current?.highlight(on))} onClick={resetSidebarExpansion}>
            <span>{translate({message: '探索'})}</span>
          </Link>
        </div>
        {loaded && <>
          <button className={s.beacon} aria-label={lampAction} title={lampAction}
            {...focusHover(on => world.current?.light(on))} onClick={() => changeSky(atNight(sky) ? day : stars)} />
          <button className={s.orb} type="button" aria-label={orbAction} title={orbAction}
            onClick={() => changeSky(atNight(sky) || sky === dusk ? day : dusk)} />
          <button className={s.mill} type="button" aria-label={ambienceLabel} aria-pressed={enabled} disabled={unavailable}
            {...hintHover(setWindHint)} onClick={toggle} />
          <button className={s.robot} aria-label={translate({message: '和机器人打招呼'})}
            {...focusHover(on => world.current?.pauseWalk(on))} onClick={story.wave} />
          <button className={s.field} aria-label={translate({message: '在草地上种一颗星星'})}
            onClick={sow} {...hintHover(hintGrass)} />
          <div aria-live="polite" className={s.dialogue}>
            {line && <div key={line} className={s.bubble}><span>{line}</span></div>}
          </div>
        </>}
        <Letter className={s.letter} world={world} loaded={loaded} />
        <ResumeLink />
        <footer className={s.controls}>
          <div role="group" aria-label={translate({message: '时段'})} className={s.times}>
            {skies.map(({Icon, name, id}) => (
              <button key={name} aria-label={name} data-time={id ?? 'auto'} data-current={sky === id}
                aria-pressed={id === undefined ? story.auto : !story.auto && sky === id} onClick={() => changeSky(id)}>
                <Icon />
              </button>
            ))}
          </div>
          <button style={{marginLeft: 'auto'}} aria-label={ambienceLabel} disabled={unavailable} aria-pressed={enabled} onClick={toggle}>
            {enabled ? <Volume2 /> : <VolumeX />}
          </button>
          <button aria-label={full ? translate({message: '退出全屏'}) : translate({message: '全屏'})} onClick={toggleFull}>
            {full ? <Minimize /> : <Maximize />}
          </button>
        </footer>
      </main>
    </Layout>
  );
}
