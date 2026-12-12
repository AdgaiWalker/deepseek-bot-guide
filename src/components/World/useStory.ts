import {useEffect, useRef, useState, type RefObject} from 'react';
import type {mountWorld} from './scene';
import {useAmbience} from './useAmbience';

type World = ReturnType<typeof mountWorld>;
const seeds = [
  '点点草地，种颗星星？',
  '开花了！再种两颗？',
  '还差一颗，记得抬头！',
];
const greetings = [
  '你好呀，我叫 Loop！',
  '打开声音，再点我！',
  '我背了一整包星星！',
];
const closeups = [
  '你选方向，我来开路！',
  '我带了星星，还有干粮。',
  '走累了就去看海吧。',
];

export function useStory(world: RefObject<World | null>) {
  const [sky, setSky] = useState(0);
  const [atSign, setAtSign] = useState(false);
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

  function travel(go: boolean) {
    window.clearTimeout(reward.current);
    setSpeech('');
    setAtSign(go);
    sound.chime(go ? 'go' : 'back');
  }

  function plant(u: number, v: number) {
    if (!world.current || atSign) return;
    world.current.plant(u, v);
    sound.chime('seed');
    const total = count + 1;
    setCount(total);
    if (total < 3) say('接住！', 730);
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
    const lines = atSign ? closeups : greetings;
    say(lines[greetingsSeen.current++ % lines.length]);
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
    atSign,
    travel,
    changeSky,
    plant,
    wave,
    sound,
    line: speech || (atSign ? '今天，想往哪儿走？' : seeds[count]),
    first: !speech && !atSign && count === 0,
    count,
  };
}
