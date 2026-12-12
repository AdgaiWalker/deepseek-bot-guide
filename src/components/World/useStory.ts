import {useEffect, useRef, useState, type RefObject} from 'react';
import type {mountWorld} from './scene';
import {useAmbience} from './useAmbience';

type World = ReturnType<typeof mountWorld>;
const greetings = [
  '你好呀，我叫 Loop！',
  '试试点一下草地。',
  '我背了一整包星星！',
];
export function useStory(world: RefObject<World | null>) {
  const [sky, setSky] = useState(0);
  const [speech, setSpeech] = useState('');
  const [count, setCount] = useState(0);
  const greetingsSeen = useRef(0);
  const reply = useRef<number>(undefined);
  const reward = useRef<number>(undefined);
  const sound = useAmbience(sky);

  function say(line: string, duration = 3200) {
    window.clearTimeout(reply.current);
    setSpeech(line);
    reply.current = window.setTimeout(() => setSpeech(''), duration);
  }

  function changeSky(index: number) {
    window.clearTimeout(reward.current);
    setSky(index);
    setSpeech('');
  }

  function plant(u: number, v: number) {
    if (!world.current) return;
    world.current.plant(u, v);
    sound.chime('seed');
    const total = count + 1;
    setCount(total);
    if (total === 1) say('再种两颗，试试看？', 2600);
    if (total === 2) say('还差一颗，记得抬头！', 2600);
    if (total === 3) {
      say('抬头看！');
      reward.current = window.setTimeout(() => {
        world.current?.celebrate();
        setSky(2);
        say('送你一场流星雨！', 4200);
      }, 940);
    }
  }

  function wave() {
    const clip = sound.greet();
    world.current?.wave(clip);
    if (clip) {
      say('Loop，Loop！', 1450);
      return;
    }
    say(greetings[greetingsSeen.current++ % greetings.length]);
  }

  useEffect(
    () => () => {
      window.clearTimeout(reply.current);
      window.clearTimeout(reward.current);
    },
    [],
  );

  return {
    sky,
    changeSky,
    plant,
    wave,
    sound,
    line: speech,
    count,
  };
}
