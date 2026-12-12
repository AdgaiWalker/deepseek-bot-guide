import * as THREE from 'three';

const {smoothstep} = THREE.MathUtils;

export function createSkylight(camera: THREE.OrthographicCamera) {
  // Keep the sky at the far end of the view, even as we walk towards the sign.
  const sky = new THREE.Group();
  sky.position.z = -65;
  camera.add(sky);
  const cube = new THREE.BoxGeometry();
  const transform = new THREE.Matrix4();
  const tint = new THREE.Color();

  function batch(count: number, geometry: THREE.BufferGeometry = cube) {
    const mesh = new THREE.InstancedMesh(
      geometry,
      new THREE.MeshBasicMaterial({
        transparent: true,
        fog: false,
        depthWrite: false,
      }),
      count,
    );
    mesh.count = 0;
    mesh.frustumCulled = false;
    sky.add(mesh);
    function pixel(x: number, y: number, w: number, h: number, color: number) {
      transform.makeScale(w, h, 0.01).setPosition(x, y, 0);
      mesh.setMatrixAt(mesh.count, transform);
      mesh.setColorAt(mesh.count++, tint.setHex(color));
    }
    return {mesh, pixel};
  }

  // Each step in the rim is a horizontal strip one pixel tall. Cut a second,
  // offset disc out of the moon, and leave two bands of sky through the sun.
  function luminary(moon: boolean) {
    const {mesh, pixel} = batch(76);
    const radius = 12;
    for (let y = -11.5; y < radius; y++) {
      if (!moon && (y === -5.5 || y === -9.5)) continue;
      const half = Math.round(Math.sqrt(radius ** 2 - y ** 2));
      const cut = 10 ** 2 - (y - 5) ** 2;
      const right = moon && cut > 0 ? Math.round(4 - Math.sqrt(cut)) : half;
      const tip = 8 - right;
      if (moon && cut > 0 && tip < half) {
        pixel((tip + half) / 2, y, half - tip, 1, 0xffeb93);
      }
      const width = Math.min(half, right) + half;
      if (width <= 0) continue;
      const face = moon
        ? y < -8
          ? 0xffcf63
          : y < -4
            ? 0xffe58b
            : 0xfffac8
        : y < -7
          ? 0xffb650
          : y < -2
            ? 0xffdf64
            : y < 4
              ? 0xfff491
              : 0xfffed3;
      pixel(-half + width / 2, y, width, 1, face);
      if (moon) pixel(-half + 0.5, y, 1, 1, y < 0 ? 0xffad48 : 0xffe481);
    }
    if (moon) {
      pixel(-6.5, -4, 3, 2, 0xffde81);
      pixel(-3, -6, 2, 2, 0xffdb79);
      pixel(6, 4, 5, 1, 0xffec82);
      pixel(6, 4, 1, 5, 0xffffda);
    }
    mesh.renderOrder = 2;
    return mesh;
  }

  const moon = luminary(true);
  const sun = luminary(false);
  const halo = batch(10, new THREE.CircleGeometry(1, 30));
  for (let i = 0; i < 10; i++) {
    const size = 13 + 0.24 * i ** 2;
    halo.pixel(0, 0, size, size, 0xffd779);
  }
  halo.mesh.renderOrder = 1;

  // An unchanging distribution gives the sky landmarks when the time changes.
  const stars = Array.from({length: 136}, (_, i) => ({
    x: ((i * 0.618034 + 0.23) % 1) - 0.5,
    y: 4.79 - ((i * 0.377439) % 1) * 4.31,
    size: i % 12 === 0 ? 0.052 : 0.018 + (i % 5) * 0.004,
    color: [0xc5e8ff, 0xfff1b8, 0xe8e0ff, 0xa6bdff][i % 4],
  }));
  // At most five meteors are in flight together, with 37 blocks each.
  const lights = batch(stars.length + 24 + 5 * 37);
  lights.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  function sparkle(x: number, y: number, size: number, color: number) {
    lights.pixel(x, y, 3 * size, size, color);
    lights.pixel(x, y, size, 3.8 * size, color);
    lights.pixel(x, y, size, size, 0xfffefa);
  }

  function shower(age: number, width: number) {
    if (age < 0 || age >= 4) return;
    for (let i = 0; i < 10; i++) {
      const t = age - i * 0.3;
      if (t < 0 || t > 1.25) continue;
      const x0 = width * (((0.9 + i * 0.382) % 1) - 0.34);
      const y0 = 5.12 - (i % 3) * 0.83;
      const dx = Math.min(7, width * 0.6);
      const dy = 2.87 + (i % 4) * 0.24;
      const glow = smoothstep(t, 0, 0.15) * (1 - smoothstep(t, 0.78, 1.25));
      const x = x0 - dx * t;
      const y = y0 - dy * t;
      const clearText = Math.max(
        smoothstep(Math.abs(x), 2.55, 2.9),
        smoothstep(y, width < 10 ? 1.65 : 1.18, 1.85),
      );
      const clearHeader = Math.max(
        smoothstep(Math.abs(x) / width, 0.32, 0.39),
        1 - smoothstep(y, 3.68, 3.96),
      );
      const size = (i % 2 ? 0.045 : 0.073) * glow * clearText * clearHeader;
      if (size < 0.002) continue;
      for (let j = 1; j <= 34; j++) {
        const p = t - j * 0.009;
        if (p < 0) break;
        const h =
          size *
          (1 - j / 35) *
          Math.max(
            1 - smoothstep(y0 - dy * p, 3.72, 4.0),
            smoothstep(Math.abs(x0 - dx * p) / width, 0.32, 0.39),
          );
        lights.pixel(
          x0 - dx * p,
          y0 - dy * p,
          1.3 * h,
          h,
          j < 8 ? 0xffee98 : j < 16 ? 0xffad60 : 0xc095ed,
        );
      }
      sparkle(x, y, size, 0xfff7ad);
    }
  }

  function update(
    time: number,
    aspect: number,
    night: number,
    sunset: number,
    showerAge: number,
    reduced: boolean,
  ) {
    const intensity = Math.max(night, sunset);
    sky.visible = intensity > 0.001;
    if (!sky.visible) return;
    sky.scale.setScalar(1 / camera.zoom);
    const width = 10 * aspect;
    const portrait = aspect <= 1;
    const x = portrait
      ? -0.25 * width
      : -THREE.MathUtils.clamp(width * 0.25, 3, 3.55);
    const y = portrait ? 0.86 : 0.99 - sunset * 0.36;
    const size =
      (portrait
        ? Math.min(0.32, aspect * 0.65)
        : Math.min(0.5, aspect * 0.36)) / 12;
    moon.visible = night > 0.001;
    moon.material.opacity = night;
    sun.visible = sunset > 0.001;
    sun.material.opacity = sunset;
    halo.mesh.material.opacity = 0.027 * intensity;
    for (const body of [moon, sun, halo.mesh]) {
      body.position.set(x, y, 0);
      body.scale.setScalar(size * (1 + 0.34 * sunset));
    }

    lights.mesh.visible = night > 0.001;
    if (!lights.mesh.visible) return;
    lights.mesh.material.opacity = night;
    lights.mesh.count = 0;
    const tick = reduced ? 0 : time;
    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      if (s.y > 3.65 && s.y < 4.72 && Math.abs(s.x) < 0.36) continue;
      if (Math.hypot(s.x * width - x, s.y - y) < size * 18) continue;
      if (s.y < (portrait ? 1.77 : 1.24) && Math.abs(s.x * width) < 2.65)
        continue;
      const r =
        s.size * (0.79 + 0.34 * Math.sin(i + tick * (1.5 + (i % 5) * 0.32)));
      if (i % 12 === 0) sparkle(s.x * width, s.y, r, s.color);
      else lights.pixel(s.x * width, s.y, r, r, s.color);
    }
    if (!reduced) shower(showerAge, width);
    lights.mesh.instanceMatrix.needsUpdate = true;
    if (lights.mesh.instanceColor) lights.mesh.instanceColor.needsUpdate = true;
  }
  return {update};
}
