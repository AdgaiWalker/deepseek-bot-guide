import {addBloom, calendarDay, growGarden, skyForHour, type Bloom} from '../../domain/landscape.ts';
import {getRecord, observe, setRecord} from '../../knowledge/records.ts';

export const lastVisit = () => getRecord('visit');
export const currentSky = () => getRecord('sky') ?? skyForHour(new Date().getHours());

// Only this adapter reads and writes the persistent garden. The painter receives
// positions and stages, and never has to decide whether a write should occur.
export function openGarden(redraw: () => void) {
  let flowers = getRecord('garden') ?? [];
  let writing = false;
  function persist(next: Bloom[]) {
    if (flowers === next) return;
    flowers = next;
    writing = true;
    try {setRecord('garden', next);} finally {writing = false;}
  }
  function grow() {
    const next = growGarden(flowers, calendarDay());
    if (next.some((b, i) => flowers[i] !== b)) {
      persist(next);
      redraw();
    }
  }
  const dispose = observe(['garden'], () => {
    if (writing) return;
    flowers = getRecord('garden') ?? [];
    grow();
    redraw();
  });
  return {
    grow, dispose,
    restore(draw: (flower: Bloom, index: number) => void) {flowers.forEach(draw);},
    plant(u: number, v: number, sky: number) {
      const {next, index} = addBloom(flowers, {u, v, sky, planted: calendarDay(), stage: 0});
      persist(next);
      return {flower: flowers[index], index};
    },
  };
}
