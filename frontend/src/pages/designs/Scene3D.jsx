import { useEffect, useRef, useState } from 'react';

/* Design 10 · 3D hero scene (three.js, loaded on demand).
   A glossy faceted core with five orbiting planets, one per risk level. Planet size follows the call count.
   Colours are read from the page's CSS variables, so the Appearance swatches recolour it. */

const LEVELS = ['critical', 'high', 'medium', 'low', 'clean'];
const RADII = [1.9, 2.3, 2.7, 3.05, 3.4];
const TILTS = [0.35, -0.5, 0.15, -0.25, 0.55];
const SPEEDS = [0.011, 0.0085, 0.0065, 0.005, 0.0038];

const cssRgb = (name, fallback) => {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v ? `rgb(${v.split(/\s+/).join(',')})` : fallback;
};

function build(THREE, host) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  Object.assign(renderer.domElement.style, { width: '100%', height: '100%', display: 'block' });
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(0, 0.4, 10.5);
  const world = new THREE.Group();
  scene.add(world);

  scene.add(new THREE.AmbientLight(0xffffff, 0.8));
  const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(3, 4, 6); scene.add(key);
  const rim = new THREE.PointLight(0xffffff, 55, 40); rim.position.set(-5, -2, 4); scene.add(rim);

  const disposables = [];
  const track = (o) => { disposables.push(o); return o; };

  // core
  const coreMat = track(new THREE.MeshStandardMaterial({ roughness: 0.28, metalness: 0.35, flatShading: true, emissiveIntensity: 0.4 }));
  const core = new THREE.Mesh(track(new THREE.IcosahedronGeometry(1.15, 1)), coreMat);
  const wire = new THREE.LineSegments(track(new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1.24, 1))), track(new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 })));
  core.add(wire);
  world.add(core);

  // orbits with a planet each
  const ringMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16 }));
  const sphereGeo = track(new THREE.SphereGeometry(1, 36, 36));
  const orbits = LEVELS.map((lvl, i) => {
    const pivot = new THREE.Group();
    pivot.rotation.x = TILTS[i];
    pivot.rotation.z = i * 0.4;
    pivot.rotation.y = i * 1.3;
    const ring = new THREE.Mesh(track(new THREE.TorusGeometry(RADII[i], 0.011, 8, 160)), ringMat);
    ring.rotation.x = Math.PI / 2;
    pivot.add(ring);
    const mat = track(new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.2, emissiveIntensity: 0.45 }));
    const planet = new THREE.Mesh(sphereGeo, mat);
    planet.position.set(RADII[i], 0, 0);
    planet.scale.setScalar(0.18);
    pivot.add(planet);
    world.add(pivot);
    return { pivot, planet, mat, lvl, target: 0.18, speed: SPEEDS[i] };
  });

  // stars
  const N = 280; const pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i += 1) {
    const r = 6 + Math.random() * 5; const a = Math.random() * Math.PI * 2; const b = Math.acos(2 * Math.random() - 1);
    pos[i * 3] = r * Math.sin(b) * Math.cos(a); pos[i * 3 + 1] = r * Math.sin(b) * Math.sin(a) * 0.7; pos[i * 3 + 2] = r * Math.cos(b) - 2;
  }
  const starGeo = track(new THREE.BufferGeometry());
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const stars = new THREE.Points(starGeo, track(new THREE.PointsMaterial({ color: 0xffffff, size: 0.045, transparent: true, opacity: 0.7, sizeAttenuation: true })));
  scene.add(stars);

  const recolor = () => {
    const primary = cssRgb('--brand-500', 'rgb(96,165,250)');
    coreMat.color.set(primary);
    coreMat.emissive.set(cssRgb('--brand-600', 'rgb(47,127,232)'));
    orbits.forEach((o) => {
      const c = cssRgb(`--risk-${o.lvl}`, '#888');
      o.mat.color.set(c);
      o.mat.emissive.set(c);
    });
    draw();
  };

  const setCounts = (counts) => {
    const max = Math.max(1, ...counts);
    orbits.forEach((o, i) => {
      const n = counts[i] || 0;
      o.target = n === 0 ? 0.1 : 0.15 + 0.22 * Math.sqrt(n / max);
      o.mat.opacity = 1;
      if (reduce) o.planet.scale.setScalar(o.target);
    });
    draw();
  };

  const mouse = { x: 0, y: 0 };
  const onMove = (e) => {
    const r = host.getBoundingClientRect();
    mouse.x = ((e.clientX - r.left) / r.width - 0.5) * 2;
    mouse.y = ((e.clientY - r.top) / r.height - 0.5) * 2;
  };
  const onLeave = () => { mouse.x = 0; mouse.y = 0; };
  host.addEventListener('pointermove', onMove);
  host.addEventListener('pointerleave', onLeave);

  let raf = 0;
  function draw() { renderer.render(scene, camera); }
  const tick = () => {
    raf = requestAnimationFrame(tick);
    core.rotation.y += 0.004; core.rotation.x += 0.0015;
    orbits.forEach((o) => {
      o.pivot.rotation.y += o.speed;
      const s = o.planet.scale.x + (o.target - o.planet.scale.x) * 0.08;
      o.planet.scale.setScalar(s);
    });
    stars.rotation.y += 0.0004;
    world.rotation.y += (mouse.x * 0.45 - world.rotation.y) * 0.05;
    world.rotation.x += (mouse.y * 0.25 - world.rotation.x) * 0.05;
    draw();
  };
  const start = () => { if (!reduce && !raf) raf = requestAnimationFrame(tick); };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  const onVis = () => (document.hidden ? stop() : start());
  document.addEventListener('visibilitychange', onVis);

  const ro = new ResizeObserver(() => {
    const w = host.clientWidth; const h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    draw();
  });
  ro.observe(host);

  recolor();
  start();

  return {
    setCounts, recolor,
    dispose() {
      stop();
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerleave', onLeave);
      disposables.forEach((d) => d.dispose?.());
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}

/** `counts` is the number of calls per level, in the order Critical, High, Medium, Low, Clean. */
export default function Scene3D({ counts }) {
  const host = useRef(null);
  const api = useRef(null);
  const latest = useRef(counts);
  const [failed, setFailed] = useState(false);
  latest.current = counts;

  useEffect(() => {
    let dead = false;
    import('three').then((THREE) => {
      if (dead || !host.current) return;
      try { api.current = build(THREE, host.current); api.current.setCounts(latest.current); } catch { setFailed(true); }
    }).catch(() => setFailed(true));
    const mo = new MutationObserver(() => api.current?.recolor());
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-scheme', 'data-theme'] });
    return () => { dead = true; mo.disconnect(); api.current?.dispose(); api.current = null; };
  }, []);

  const key = counts.join(',');
  useEffect(() => { api.current?.setCounts(latest.current); }, [key]);

  if (failed) return <div className="d-scene d-scene-off" aria-hidden="true" />;
  return <div className="d-scene" ref={host} aria-hidden="true" />;
}
