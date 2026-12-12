import * as THREE from 'three';

// Pixel coordinates start at the top left of each glyph, with the baseline at 12.
const glyphs = {
  G: [
    '..#######..',
    '.#########.',
    '###########',
    '###.....###',
    '###........',
    '###........',
    '###..######',
    '###..######',
    '###.....###',
    '###########',
    '.#########.',
    '..#######..',
  ],
  o: [
    '..#####..',
    '.#######.',
    '#########',
    '###...###',
    '###...###',
    '###...###',
    '#########',
    '.#######.',
    '..#####..',
  ],
  d: [
    '......###',
    '......###',
    '......###',
    '..#######',
    '.########',
    '#########',
    '###...###',
    '###...###',
    '###...###',
    '#########',
    '.########',
    '..#######',
  ],
  l: Array<string>(12).fill('###'),
  p: [
    '#######..',
    '########.',
    '#########',
    '###...###',
    '###...###',
    '###...###',
    '#########',
    '########.',
    '#######..',
    '###......',
    '###......',
    '###......',
  ],
  star: [
    '...#...',
    '...#...',
    '..###..',
    '#######',
    '..###..',
    '...#...',
    '...#...',
  ],
};

type Point = [number, number];
type Palette = {top: number; bottom: number; side: number; base: number};
const ink = {top: 0x142855, bottom: 0x101c42, side: 0x101c42, base: 0x101c42};
const indigo = {...ink, side: 0x6070cf, base: 0x4143a7};
const cream = {top: 0xffffff, bottom: 0xfff4d2, side: 0xffe09a, base: 0xffc367};
const gold = {top: 0xffffa1, bottom: 0xffc91d, side: 0xffb027, base: 0xff881a};

export function createLetters() {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  // A shallow oblique extrusion keeps the whole word readable head on.
  function vertex(x: number, y: number, z: number, tint: THREE.Color) {
    positions.push(x - z * 0.4, -y + z * 0.8, z);
    colors.push(tint.r, tint.g, tint.b);
  }

  function connect() {
    const i = positions.length / 3 - 4;
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  function layer(
    pixels: Point[],
    padding: number,
    front: number,
    depth: number,
    palette: Palette,
  ) {
    // Dilate the glyphs on a quarter-pixel grid to form the outlines.
    const mask = new Set<number>();
    const stride = 512;
    const edge = padding * 4;
    for (const [x, y] of pixels) {
      for (let j = -edge; j < 4 + edge; j++) {
        for (let i = -edge; i < 4 + edge; i++) {
          mask.add((y * 4 + j + 4) * stride + x * 4 + i + 4);
        }
      }
    }
    const top = new THREE.Color(palette.top);
    const base = new THREE.Color(palette.bottom);
    const side = new THREE.Color(palette.side);
    const underside = new THREE.Color(palette.base);
    const tint = (y: number) =>
      top.clone().lerp(base, THREE.MathUtils.clamp(y / 12, 0, 1));

    function wall(
      x: number,
      y: number,
      dx: number,
      dy: number,
      color: THREE.Color,
    ) {
      vertex(x, y, front, color);
      vertex(x, y, front - depth, color);
      vertex(x + dx, y + dy, front - depth, color);
      vertex(x + dx, y + dy, front, color);
      connect();
    }

    function span(start: number, step: number, normal: number) {
      let length = 1;
      let next = start + step;
      while (mask.has(next) && !mask.has(next + normal)) {
        length++;
        next += step;
      }
      return length / 4;
    }

    // One front strip per run and one wall per exposed contour segment.
    for (const cell of mask) {
      const x = ((cell % stride) - 4) / 4;
      const y = (Math.floor(cell / stride) - 4) / 4;
      const left = !mask.has(cell - 1);
      const above = !mask.has(cell - stride);
      if (left) {
        let end = cell;
        while (mask.has(end + 1)) end++;
        const right = x + (end - cell + 1) / 4;
        const a = tint(y);
        const b = tint(y + 0.25);
        vertex(x, y, front, a);
        vertex(x, y + 0.25, front, b);
        vertex(right, y + 0.25, front, b);
        vertex(right, y, front, a);
        connect();
      }
      if (left && (above || mask.has(cell - stride - 1))) {
        wall(x, y, 0, span(cell, stride, -1), side);
      }
      if (!mask.has(cell + 1) && (above || mask.has(cell - stride + 1))) {
        const height = span(cell, stride, 1);
        wall(x + 0.25, y + height, 0, -height, side);
      }
      if (!mask.has(cell + stride) && (left || mask.has(cell + stride - 1))) {
        wall(x, y + 0.25, span(cell, 1, stride), 0, underside);
      }
      if (above && (left || mask.has(cell - stride - 1))) {
        const width = span(cell, 1, -stride);
        wall(x + width, y, -width, 0, side);
      }
    }
  }

  // Keep each outline with its own face, but draw the entire word in one mesh.
  const keys: {
    start: number;
    end: number;
    x: number;
    y: number;
    half: number;
    star: boolean;
    lift: number;
    struck: number;
  }[] = [];
  function stamp(rows: string[], left: number, top: number) {
    const pixels: Point[] = [];
    const start = positions.length;
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        if (row[x] === '#') pixels.push([left + x, top + y]);
      }
    });
    const star = rows === glyphs.star;
    if (star) {
      layer(pixels, 0.5, 0, 0.5, ink);
      layer(pixels, 0, 0.3, 0.3, gold);
    } else {
      layer(pixels, 0.75, -1.35, 0.8, ink);
      layer(pixels, 0.75, 0, 1.35, indigo);
      layer(pixels, 0, 0.45, 0.45, cream);
    }
    const half = rows[0].length / 2;
    keys.push({
      start,
      end: positions.length,
      star,
      x: left + half,
      y: -top - rows.length / 2,
      half: half + 0.5,
      lift: 0,
      struck: -Infinity,
    });
  }

  stamp(glyphs.star, 0, 5);
  let pen = 10;
  for (const letter of ['G', 'o', 'o', 'd', 'l', 'o', 'o', 'p'] as const) {
    const rows = glyphs[letter];
    stamp(rows, pen, letter === 'o' || letter === 'p' ? 3 : 0);
    pen += rows[0].length + 1;
  }
  stamp(glyphs.star, pen + 2, 1);

  const geometry = new THREE.BufferGeometry();
  const vertices = new THREE.Float32BufferAttribute(positions, 3);
  vertices.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', vertices);
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeBoundingBox();
  const center = geometry.boundingBox!.getCenter(new THREE.Vector3());
  const size = geometry.boundingBox!.getSize(new THREE.Vector3());
  const scale = 10.5 / size.x;
  geometry.center().scale(scale, scale, scale);
  const rest = vertices.array.slice();

  let previous = 0;
  let hovered = -1;
  let startWave = -Infinity;
  function ripple(time: number) {
    startWave = time;
  }

  function pulse(age: number) {
    return age < 0 || age > 0.33 ? 0 : Math.sin((Math.PI * age) / 0.33) ** 2;
  }

  function react(time: number, u: number, v: number, reduced: boolean) {
    const dt = THREE.MathUtils.clamp(time - previous, 0, 0.08);
    previous = time;
    if (reduced) startWave = -Infinity;
    const x = center.x + (u - 0.5) * size.x;
    const hit =
      !reduced && v >= 0 && v <= 1
        ? keys.findIndex((key) => Math.abs(x - key.x) <= key.half)
        : -1;
    if (hit >= 0 && hit !== hovered) keys[hit].struck = time;
    hovered = hit;
    let changed = false;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (reduced) key.struck = -Infinity;
      const neighbor = Math.max(
        keys[i - 1]?.struck ?? -Infinity,
        keys[i + 1]?.struck ?? -Infinity,
      );
      const target = Math.max(
        hit === i ? 0.68 : 0,
        pulse(time - key.struck),
        0.32 * pulse(time - neighbor - 0.045),
        0.82 * pulse(time - startWave - i * 0.054),
      );
      let lift = reduced ? 0 : THREE.MathUtils.damp(key.lift, target, 23, dt);
      if (Math.abs(lift - target) < 0.001) lift = target;
      if (lift === key.lift) continue;
      key.lift = lift;
      // Rebase every pose on the original extrusion, including its back rim.
      const midX = (key.x - center.x) * scale;
      const midY = (key.y - center.y) * scale;
      for (let j = key.start; j < key.end; j += 3) {
        if (key.star) {
          vertices.array[j] = rest[j] + (rest[j] - midX) * lift * 0.22;
          vertices.array[j + 1] =
            rest[j + 1] + (rest[j + 1] - midY) * lift * 0.22;
        } else {
          vertices.array[j + 1] = rest[j + 1] + lift * 0.19;
        }
      }
      changed = true;
    }
    if (changed) vertices.needsUpdate = true;
  }

  const group = new THREE.Group();
  group.add(
    new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({vertexColors: true, fog: false}),
    ),
  );
  return Object.assign(group, {react, ripple});
}
