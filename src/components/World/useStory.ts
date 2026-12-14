import {currentSky} from './visits';
import {translate} from '@docusaurus/Translate';
import {useEffect, useRef, useState, type RefObject} from 'react';
import {getRecord, observe, setRecord} from '../../knowledge/records';
import {atNight, calendarDay, skyForHour, stars} from '../../domain/landscape';
import type {mountWorld} from './scene';
import {useAmbience} from './useAmbience';

type World = ReturnType<typeof mountWorld>;
export function useStory(world: RefObject<World | null>) {
  const [sky, setSky] = useState(0);
  const [auto, setAuto] = useState(true);
  const [line, setLine] = useState('');
  const [count, setCount] = useState(0);
  const reply = useRef<number>(undefined);
  const reward = useRef<number>(undefined);
  const override = useRef<number | undefined>(undefined);
  const celebrating = useRef(false);
  const sound = useAmbience(sky);

  function say(text: string, duration = 3200) {
    window.clearTimeout(reply.current);
    setLine(text);
    reply.current = window.setTimeout(() => setLine(''), duration);
  }
  function cancelReward() {
    window.clearTimeout(reward.current);
    celebrating.current = false;
    world.current?.endShower();
  }
  function changeSky(index?: number) {
    cancelReward();
    override.current = index;
    setRecord('sky', index);
    setAuto(index === undefined);
    setSky(index ?? skyForHour(new Date().getHours()));
    setLine('');
  }

  function plant(u: number, v: number) {
    if (!world.current) return;
    world.current.plant(u, v);
    sound.chime('seed');
    const total = count + 1;
    setCount(total);
    if (total === 1) say(translate({message: '再种两颗，试试看？'}), 2600);
    if (total === 2) say(translate({message: '还差一颗，记得抬头！'}), 2600);
    if (total === 3) {
      if (world.current.reduced()) return say(translate({message: '三颗星星都开花了！'}));
      say(translate({message: '抬头看！'}));
      reward.current = window.setTimeout(() => {
        if (document.hidden || !world.current) return;
        world.current.celebrate();
        if (override.current === undefined && !atNight(sky) && !world.current.reduced()) {
          celebrating.current = true;
          setSky(stars);
          reward.current = window.setTimeout(() => {
            celebrating.current = false;
            setSky(currentSky());
          }, 4800);
        }
        say(translate({message: '送你一场流星雨！'}), 3800);
      }, 940);
    }
  }

  useEffect(() => {
    const sync = () => {
      if (document.hidden || celebrating.current) return;
      setSky(override.current ?? skyForHour(new Date().getHours()));
      world.current?.grow();
    };
    const read = () => {
      override.current = getRecord('sky');
      setAuto(override.current === undefined);
      sync();
    };
    const visibility = () => {
      if (document.hidden) {
        cancelReward();
        setLine('');
      } else sync();
    };
    read();
    const stop = observe(['sky'], read);
    const clock = window.setInterval(sync, 15000);
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('focus', sync);
    return () => {
      stop();
      window.clearInterval(clock);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('focus', sync);
      window.clearTimeout(reply.current);
      window.clearTimeout(reward.current);
    };
  }, [world]);

  return {
    sky, auto, changeSky, plant, sound, line, count,
    wave() {
      world.current?.wave(sound.greet());
      say(translate({message: 'Loop，Loop！'}), 1450);
    },
    rememberVisit() {
      // Only mark days with a real interaction. Reloading after a clear leaves storage empty.
      const today = calendarDay();
      if (getRecord('visit') !== today) setRecord('visit', today);
    },
  };
}
