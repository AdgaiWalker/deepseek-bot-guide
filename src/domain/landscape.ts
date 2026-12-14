export type Bloom = {u: number; v: number; sky: number; planted: number; stage: number};
export const maxBlooms = 12;

// Keep existing sky IDs stable for saved flowers and the three original palettes.
export const day = 0, dusk = 1, stars = 2, dawn = 3, midnight = 4;
export const atNight = (sky: number) => sky === stars || sky === midnight;

export function skyForHour(hour: number) {
  if (hour < 5 || hour >= 23) return midnight;
  if (hour < 8) return dawn;
  if (hour < 16) return day;
  if (hour < 19) return dusk;
  return stars;
}

export function calendarDay(date = new Date()) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
}

export function growthStage(stage: number, age: number) {
  return Math.max(stage, age >= 3 ? 2 : age >= 1 ? 1 : 0);
}

export function growGarden(flowers: Bloom[], today: number) {
  return flowers.map(flower => {
    const age = today - flower.planted;
    const stage = growthStage(flower.stage, age);
    return stage === flower.stage ? flower : {...flower, stage};
  });
}

// Once the garden is full, tend the closest clump without replacing an old memory.
export function addBloom(flowers: Bloom[], seed: Bloom) {
  if (flowers.length < maxBlooms) return {next: [...flowers, seed], index: flowers.length};
  const distance = (flower: Bloom) => (flower.u - seed.u) ** 2 + (flower.v - seed.v) ** 2;
  const index = flowers.reduce((closest, flower, i) => distance(flower) < distance(flowers[closest]) ? i : closest, 0);
  return {next: flowers, index};
}
