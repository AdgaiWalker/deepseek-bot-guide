import * as THREE from 'three';

// Pixel coordinates start at the top left of each glyph, with the baseline at 12.
const round = ['..#####..', '.#######.', '#########'];
const oval = [...round, '###...###', '###...###', '###...###', ...round.slice().reverse()];
const stem = Array<string>(3).fill('###');
const glyphs = {
  G: ['..#######..', '.#########.', '###########', '###.....###', '###........', '###........',
      '###..######', '###..######', '###.....###', '###########', '.#########.', '..#######..'],
  o: oval,
  d: [...stem.map(r => '......' + r), ...oval.map(r => r.slice(0, 6) + '###')],
  p: [...oval.map(r => '###' + r.slice(3)), ...stem.map(r => r + '......')],
  l: Array<string>(12).fill('###'),
  star: ['...#...', '...#...', '..###..', '#######', '..###..', '...#...', '...#...'],
};

type Point = [number, number];
// [top, bottom, side, base]
type Palette = [number, number, number, number];
const ink: Palette = [0x142855, 0x101c42, 0x101c42, 0x101c42];
const indigo: Palette = [0x142855, 0x101c42, 0x6070cf, 0x4143a7];
const cream: Palette = [0xffffff, 0xfff4d2, 0xffe09a, 0xffc367];
const gold: Palette = [0xffffa1, 0xffc91d, 0xffb027, 0xff881a];

function buildLetters() {
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const stride = 512, mask = new Uint8Array(stride * 80);
  const topCol = new THREE.Color(), baseCol = new THREE.Color();
  const sideCol = new THREE.Color(), underCol = new THREE.Color();
  const tints = Array.from({length: 49}, () => new THREE.Color());

  // A shallow oblique extrusion keeps the whole word readable head on.
  function vertex(x: number, y: number, z: number, c: THREE.Color) {
    positions.push(x - z * 0.4, -y + z * 0.8, z);
    colors.push(c.r, c.g, c.b);
  }
  function connect() {
    const i = positions.length / 3 - 4;
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  function layer(pixels: Point[], padding: number, front: number, depth: number, palette: Palette) {
    const cells: number[] = [], edge = padding * 4;
    for (const [x, y] of pixels) {
      for (let j = -edge; j < 4 + edge; j++) {
        for (let i = -edge; i < 4 + edge; i++) {
          const cell = (y * 4 + j + 4) * stride + x * 4 + i + 4;
          if (!mask[cell]) {
            cells.push(cell);
            mask[cell] = 1;
          }
        }
      }
    }
    topCol.setHex(palette[0]);
    baseCol.setHex(palette[1]);
    sideCol.setHex(palette[2]);
    underCol.setHex(palette[3]);
    for (let i = 0; i < 49; i++) tints[i].copy(topCol).lerp(baseCol, i / 48);
    const tint = (y: number) => tints[THREE.MathUtils.clamp(y * 4, 0, 48)];

    function wall(x: number, y: number, dx: number, dy: number, c: THREE.Color) {
      vertex(x, y, front, c);
      vertex(x, y, front - depth, c);
      vertex(x + dx, y + dy, front - depth, c);
      vertex(x + dx, y + dy, front, c);
      connect();
    }
    function span(start: number, step: number, normal: number) {
      let len = 1, next = start + step;
      while (mask[next] && !mask[next + normal]) {
        len++;
        next += step;
      }
      return len / 4;
    }

    // One front strip per run and one wall per exposed contour segment.
    for (const cell of cells) {
      const x = ((cell % stride) - 4) / 4, y = (Math.floor(cell / stride) - 4) / 4;
      const left = !mask[cell - 1], above = !mask[cell - stride];
      if (left) {
        let end = cell;
        while (mask[end + 1]) end++;
        const right = x + (end - cell + 1) / 4, a = tint(y), b = tint(y + 0.25);
        vertex(x, y, front, a);
        vertex(x, y + 0.25, front, b);
        vertex(right, y + 0.25, front, b);
        vertex(right, y, front, a);
        connect();
      }
      if (left && (above || mask[cell - stride - 1])) wall(x, y, 0, span(cell, stride, -1), sideCol);
      if (!mask[cell + 1] && (above || mask[cell - stride + 1])) {
        const h = span(cell, stride, 1);
        wall(x + 0.25, y + h, 0, -h, sideCol);
      }
      if (!mask[cell + stride] && (left || mask[cell + stride - 1])) wall(x, y + 0.25, span(cell, 1, stride), 0, underCol);
      if (above && (left || mask[cell - stride - 1])) {
        const w = span(cell, 1, -stride);
        wall(x + w, y, -w, 0, sideCol);
      }
    }
    for (const cell of cells) mask[cell] = 0;
  }

  // Keep each outline with its own face, but draw the entire word in one mesh.
  const keys: Array<{start: number; end: number; star: boolean; x: number; y: number; half: number}> = [];
  function stamp(rows: string[], left: number, top: number) {
    const pixels: Point[] = [], start = positions.length;
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) if (row[x] === '#') pixels.push([left + x, top + y]);
    });
    const star = rows === glyphs.star;
    const layers: Array<[number, number, number, Palette]> = star
      ? [[0.5, 0, 0.5, ink], [0, 0.3, 0.3, gold]]
      : [[0.75, -1.35, 0.8, ink], [0.75, 0, 1.35, indigo], [0, 0.45, 0.45, cream]];
    for (const spec of layers) layer(pixels, ...spec);
    const half = rows[0].length / 2;
    keys.push({start, end: positions.length, star, x: left + half, y: -top - rows.length / 2, half: half + 0.5});
  }

  stamp(glyphs.star, 0, 5);
  let pen = 10;
  for (const ch of ['G', 'o', 'o', 'd', 'l', 'o', 'o', 'p'] as const) {
    const rows = glyphs[ch];
    stamp(rows, pen, ch === 'o' || ch === 'p' ? 3 : 0);
    pen += rows[0].length + 1;
  }
  stamp(glyphs.star, pen + 2, 1);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeBoundingBox();
  const center = geometry.boundingBox!.getCenter(new THREE.Vector3());
  const size = geometry.boundingBox!.getSize(new THREE.Vector3());
  const scale = 10.5 / size.x;
  geometry.center().scale(scale, scale, scale);
  return {geometry, keys, center, size, scale};
}

// Share immutable rest pose and topology across mounts; each mount gets mutable vertices.
let template: ReturnType<typeof buildLetters> | undefined;
export function createLetters() {
  const data = template ??= buildLetters();
  const {center, size, scale} = data;
  const keys = data.keys.map(key => ({...key, lift: 0, struck: -Infinity}));
  const geometry = new THREE.BufferGeometry();
  const rest = data.geometry.getAttribute('position').array;
  const vertices = new THREE.Float32BufferAttribute(rest, 3).setUsage(THREE.DynamicDrawUsage);
  geometry.setIndex(data.geometry.index);
  geometry.setAttribute('color', data.geometry.getAttribute('color'));
  geometry.setAttribute('position', vertices);

  let previous = 0, hovered = -1, startWave = -Infinity;
  const pulse = (age: number) => (age < 0 || age > 0.33 ? 0 : Math.sin((Math.PI * age) / 0.33) ** 2);

  function react(time: number, u: number, v: number, reduced: boolean) {
    const dt = THREE.MathUtils.clamp(time - previous, 0, 0.08);
    previous = time;
    if (reduced) startWave = -Infinity;
    const x = center.x + (u - 0.5) * size.x;
    const hit = !reduced && v >= 0 && v <= 1 ? keys.findIndex(k => Math.abs(x - k.x) <= k.half) : -1;
    if (hit >= 0 && hit !== hovered) keys[hit].struck = time;
    hovered = hit;
    let changed = false;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (reduced) key.struck = -Infinity;
      const neighbor = Math.max(keys[i - 1]?.struck ?? -Infinity, keys[i + 1]?.struck ?? -Infinity);
      const target = Math.max(hit === i ? 0.68 : 0, pulse(time - key.struck),
        0.32 * pulse(time - neighbor - 0.045), 0.82 * pulse(time - startWave - i * 0.054));
      let lift = reduced ? 0 : THREE.MathUtils.damp(key.lift, target, 23, dt);
      if (Math.abs(lift - target) < 0.001) lift = target;
      if (lift === key.lift) continue;
      key.lift = lift;
      const midX = (key.x - center.x) * scale, midY = (key.y - center.y) * scale;
      for (let j = key.start; j < key.end; j += 3) {
        if (key.star) {
          vertices.array[j] = rest[j] + (rest[j] - midX) * lift * 0.22;
          vertices.array[j + 1] = rest[j + 1] + (rest[j + 1] - midY) * lift * 0.22;
        } else vertices.array[j + 1] = rest[j + 1] + lift * 0.19;
      }
      changed = true;
    }
    if (changed) vertices.needsUpdate = true;
  }

  const group = new THREE.Group();
  group.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({vertexColors: true, fog: false})));
  return Object.assign(group, {
    react,
    ripple(time: number) {
      startWave = time;
    },
  });
}
