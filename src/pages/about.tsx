import {useEffect, useRef, useState} from 'react';
import {translate} from '@docusaurus/Translate';
import useBaseUrl from '@docusaurus/useBaseUrl';
import Layout from '@theme/Layout';
import type {mountPortrait} from '../components/World/portrait';
import {useGreeting} from '../components/World/useGreeting';
import {RIVER_MANIFEST_PATH} from '../domain/river';
import {registeredStreams} from '../stream-registry';
import s from './about.module.css';

const invitation = translate({message: '带个问题来 DIYBOT 探索群聊聊。还没想好从哪儿开始，也没关系。'});

function Loop() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const portrait = useRef<ReturnType<typeof mountPortrait>>(null);
  const [ready, setReady] = useState(false);
  const greet = useGreeting();

  useEffect(() => {
    let live = true;
    import(/* webpackChunkName: "goodloop-portrait" */ '../components/World/portrait').then(({mountPortrait}) => {
      if (live && canvas.current) setReady(!!(portrait.current = mountPortrait(canvas.current)));
    }).catch(() => { /* Invitation and QR code work without WebGL. */ });
    return () => {
      live = false;
      portrait.current?.dispose();
      portrait.current = null;
    };
  }, []);

  return (
    <button type="button" className={s.loop} hidden={!ready}
      aria-label={translate({message: '和机器人打招呼'})}
      onClick={() => portrait.current?.wave(greet())}
      onPointerMove={e => {
        const box = e.currentTarget.getBoundingClientRect();
        portrait.current?.look((e.clientX - box.left) / box.width * 2 - 1, (e.clientY - box.top) / box.height * -2 + 1);
      }}
      onPointerLeave={() => portrait.current?.look(0, 0)}>
      <canvas aria-hidden="true" width={360} height={240} ref={canvas} />
    </button>
  );
}

export default function About() {
  const code = useBaseUrl('/img/diybot-wechat.png');
  return (
    <Layout title={translate({message: '关于 Goodloop'})} description={invitation} noFooter>
      <main className={s.page}>
        <header className={s.intro}>
          <h1>{translate({message: '永葆好奇心'})}</h1>
          <p>{invitation}</p>
        </header>
        <article className={s.letter}>
          <p>{translate({message: '刚上大学时，我想做一个项目，却不知道怎么写代码。我去找老师，翻教程，试着让 AI 帮我把想法做出来。'})}</p>
          <p>{translate({message: '一路上，我慢慢学会了一种探索的方法。把问题说清楚，动手试一小步，再看结果里藏着什么新问题。'})}</p>
          <p>{translate({message: '我把这些尝试写进了 Goodloop。在群里，我们可以一起拆解问题，试试彼此的办法。'})}</p>
          <aside className={s.streams} aria-label={translate({id: 'about.streams.aria', message: '汇入水流'})}>
            <span className={s.streamsLabel}>{translate({id: 'about.streams.label', message: '汇入水流'})}</span>
            {registeredStreams.map(stream => (
              <a key={stream.id} href={stream.origin} target="_blank" rel="noopener noreferrer">
                {stream.name} ↗
              </a>
            ))}
            <a href={`/${RIVER_MANIFEST_PATH}`} target="_blank" rel="noopener noreferrer">
              {translate({id: 'about.streams.protocol', message: '开放协议'})}
            </a>
          </aside>
        </article>
        <figure className={s.contact} aria-label={translate({message: '加入 DIYBOT 微信群'})}>
          <Loop />
          <a className={s.code} href={code} aria-label={translate({message: '打开 dora 的微信二维码'})}>
            <img width={1080} height={1080} alt={translate({message: 'dora 的个人微信二维码'})} src={code} />
          </a>
          <figcaption>
            <p>{translate({message: '先加我的私人微信 dora'})}</p>
            <p>{translate({message: '备注「DIYBOT」，我再拉你进群。'})}</p>
            <a href={code} download="diybot-wechat.png" className={s.save}>{translate({message: '保存微信二维码'})}</a>
          </figcaption>
        </figure>
      </main>
    </Layout>
  );
}
