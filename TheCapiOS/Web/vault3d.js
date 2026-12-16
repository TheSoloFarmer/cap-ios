/* ============================================================================
 * vault3d.js — the Hot World vault, as a LOCAL 3D DOOR on the card (three.js r186).
 *
 * This is NOT a full-screen cinematic. A small, contained canvas on the RIGHT of the vault
 * card holds a heavy chained vault DOOR. Unlocking plays a smooth, realistic 3D animation IN
 * PLACE: the gold chains unlatch and fall away, the lock wheel spins, and the door swings open
 * on its hinge into a dark interior — like a real door opening. It does NOT light up the screen
 * (no flash, no scrim, no screen-wide glow). Sealing is the reverse: the door swings shut and the
 * chains forge back across. The card's text stays on the LEFT, always readable.
 *
 * three.js is bundled locally (three.module.min.js + three.core.min.js) so it works offline.
 * app.js feature-detects (supported()) and falls back to a contained CSS door on weak/software GPUs.
 *
 * Public API (window.VaultFx3D):
 *   supported() -> bool
 *   mount(canvas, open) -> controller          // build the door at a static state
 *   controller.animate(toOpen, onMid, done)    // play the open/close; onMid() at the commit frame
 *   controller.setStatic(open) / .resize() / .dispose()
 * ==========================================================================*/
import * as THREE from "./three.module.min.js";

(function () {
  "use strict";

  let _sup = null;
  function supported() {
    if (_sup !== null) return _sup;
    try {
      const c = document.createElement("canvas");
      const gl = c.getContext("webgl2", { failIfMajorPerformanceCaveat: true })
              || c.getContext("webgl",  { failIfMajorPerformanceCaveat: true });
      if (!gl) { _sup = false; return _sup; }
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      const r = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "") : "";
      if (/swiftshader|software|llvmpipe|mesa offscreen|basic render/i.test(r)) { _sup = false; return _sup; }
      if (navigator.deviceMemory && navigator.deviceMemory < 2) { _sup = false; return _sup; }
      _sup = true;
    } catch (e) { _sup = false; }
    return _sup;
  }

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeInOut = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

  const DOOR_W = 2.0, DOOR_H = 2.5, HINGE_X = -1.0, OPEN_ANGLE = -1.92;  // ~ -110°

  function mount(canvas, open) {
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      renderer.setClearColor(0x000000, 0);
      if ("outputColorSpace" in renderer) renderer.outputColorSpace = THREE.SRGBColorSpace;
    } catch (e) { return null; }

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1.5, 0.1, 100);
    camera.position.set(1.9, 0.55, 4.5); camera.lookAt(-0.15, 0, 0);

    // Contained lighting — warm key + cool rim. No animated flood: opening must NOT light the screen.
    scene.add(new THREE.AmbientLight(0x3a3360, 0.95));
    const key = new THREE.DirectionalLight(0xfff1d8, 1.7); key.position.set(3, 4, 5); scene.add(key);
    const rim = new THREE.DirectionalLight(0x7a5cff, 0.55); rim.position.set(-4, 1.5, -2); scene.add(rim);
    const inner = new THREE.PointLight(0xff9a3c, 0.0, 5, 2); inner.position.set(0.1, 0, -0.9); scene.add(inner); // faint interior ember

    // Materials
    const steel = new THREE.MeshStandardMaterial({ color: 0x3b3b46, metalness: 0.95, roughness: 0.34 });
    const steelDark = new THREE.MeshStandardMaterial({ color: 0x24242c, metalness: 0.9, roughness: 0.45 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xe8be55, metalness: 1.0, roughness: 0.26, emissive: 0x2a1d04, emissiveIntensity: 0.18 });
    const voidMat = new THREE.MeshStandardMaterial({ color: 0x0b0914, metalness: 0.2, roughness: 0.95, side: THREE.BackSide });

    const root = new THREE.Group(); scene.add(root);

    // Dark interior box behind the door so an open door reveals depth (not the page).
    const interior = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.7, 1.3), voidMat);
    interior.position.set(0, 0, -0.75); root.add(interior);

    // Frame around the opening (4 bars).
    const frame = new THREE.Group(); root.add(frame);
    const barH = new THREE.BoxGeometry(2.5, 0.26, 0.42), barV = new THREE.BoxGeometry(0.26, 2.9, 0.42);
    const ft = new THREE.Mesh(barH, steelDark); ft.position.set(0, 1.42, 0.0); frame.add(ft);
    const fb = new THREE.Mesh(barH, steelDark); fb.position.set(0, -1.42, 0.0); frame.add(fb);
    const fl = new THREE.Mesh(barV, steelDark); fl.position.set(-1.18, 0, 0.0); frame.add(fl);
    const fr = new THREE.Mesh(barV, steelDark); fr.position.set(1.18, 0, 0.0); frame.add(fr);

    // Door, hinged on the LEFT edge (pivot group at x = HINGE_X).
    const doorPivot = new THREE.Group(); doorPivot.position.set(HINGE_X, 0, 0.04); root.add(doorPivot);
    const door = new THREE.Mesh(new THREE.BoxGeometry(DOOR_W, DOOR_H, 0.16), steel);
    door.position.set(DOOR_W / 2, 0, 0); doorPivot.add(door);            // centred relative to hinge
    // gold perimeter trim
    const trimT = new THREE.Mesh(new THREE.BoxGeometry(DOOR_W - 0.1, 0.09, 0.19), gold); trimT.position.set(DOOR_W / 2, DOOR_H / 2 - 0.16, 0.0); doorPivot.add(trimT);
    const trimB = trimT.clone(); trimB.position.y = -DOOR_H / 2 + 0.16; doorPivot.add(trimB);
    // rivets along the trim (instanced)
    const rivetN = 14;
    const rivets = new THREE.InstancedMesh(new THREE.SphereGeometry(0.055, 8, 6), gold, rivetN);
    const rd = new THREE.Object3D(); let ri = 0;
    for (let k = 0; k < 7; k++) { const x = 0.25 + k * 0.25; [DOOR_H / 2 - 0.16, -DOOR_H / 2 + 0.16].forEach((y) => { rd.position.set(x, y, 0.1); rd.updateMatrix(); rivets.setMatrixAt(ri++, rd.matrix); }); }
    rivets.instanceMatrix.needsUpdate = true; doorPivot.add(rivets);
    // central lock wheel (a hub + spokes) that spins on open
    const wheel = new THREE.Group(); wheel.position.set(DOOR_W / 2, 0, 0.12); doorPivot.add(wheel);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.12, 20), gold); hub.rotation.x = Math.PI / 2; wheel.add(hub);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.05, 8, 24), gold); wheel.add(ring);
    for (let a = 0; a < 4; a++) { const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.06, 0.06), gold); spoke.rotation.z = a * Math.PI / 4; wheel.add(spoke); }

    // Chains across the door (3 horizontal bands of links). Home transforms + fall velocities.
    const perBand = 7, bands = 3, chainN = perBand * bands;
    const chains = new THREE.InstancedMesh(new THREE.TorusGeometry(0.16, 0.052, 6, 10),
      new THREE.MeshStandardMaterial({ color: 0xd9ad48, metalness: 1.0, roughness: 0.3, emissive: 0x241803, emissiveIntensity: 0.16 }), chainN);
    doorPivot.add(chains);
    const chainHome = [], cd = new THREE.Object3D(); let ci = 0;
    for (let b = 0; b < bands; b++) {
      const y = (b - 1) * 0.72;
      for (let k = 0; k < perBand; k++) {
        const x = 0.18 + k * ((DOOR_W - 0.36) / (perBand - 1));
        chainHome.push({ x, y, z: 0.13, rx: Math.PI / 2, ry: (k % 2) * Math.PI / 2,
          vx: (Math.random() - 0.3) * 1.2, vy: -(1.2 + Math.random() * 1.4), vz: 0.8 + Math.random() * 1.2, spin: (Math.random() - 0.5) * 10 });
        cd.position.set(x, y, 0.13); cd.rotation.set(Math.PI / 2, (k % 2) * Math.PI / 2, 0); cd.updateMatrix();
        chains.setMatrixAt(ci++, cd.matrix);
      }
    }
    chains.instanceMatrix.needsUpdate = true;

    function setChains(p) {   // p: 0 = latched (home), 1 = fully unlatched/gone
      for (let i = 0; i < chainN; i++) {
        const h = chainHome[i];
        cd.position.set(h.x + h.vx * p, h.y + h.vy * p - 1.4 * p * p, h.z + h.vz * p);
        cd.rotation.set(h.rx + h.spin * p, h.ry, h.spin * p * 0.5);
        const s = clamp(1 - p * 1.05, 0, 1); cd.scale.setScalar(s);
        cd.updateMatrix(); chains.setMatrixAt(i, cd.matrix);
      }
      chains.instanceMatrix.needsUpdate = true;
    }

    // ---- state + render loop (runs ONLY while animating; static otherwise = no battery drain) ----
    let isOpen = !!open, raf = 0, disposed = false;
    function applyStatic(o) {
      doorPivot.rotation.y = o ? OPEN_ANGLE : 0;
      wheel.rotation.z = o ? Math.PI * 0.75 : 0;
      setChains(o ? 1 : 0);
      inner.intensity = o ? 0.9 : 0.0;
    }
    function resize() {
      const w = canvas.clientWidth || 180, h = canvas.clientHeight || 130;
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); render();
    }
    function render() { if (!disposed) try { renderer.render(scene, camera); } catch (e) {} }

    function animate(toOpen, onMid, done) {
      let fired = false; const fire = () => { if (!fired) { fired = true; try { onMid && onMid(); } catch (e) {} } };
      const T = toOpen
        ? { chain: 560, wheel: [360, 820], door: [700, 1700], end: 1760 }   // unlatch -> spin -> swing
        : { door: [120, 1000], wheel: [700, 1120], chain: [1000, 1620], end: 1680 }; // swing shut -> spin -> forge
      let t0 = 0;
      const step = (now) => {
        if (disposed) return;
        if (!t0) t0 = now; const e = now - t0;
        if (toOpen) {
          setChains(easeOutCubic(clamp(e / T.chain, 0, 1)));
          wheel.rotation.z = lerp(0, Math.PI * 0.75, easeInOut(clamp((e - T.wheel[0]) / (T.wheel[1] - T.wheel[0]), 0, 1)));
          const dp = clamp((e - T.door[0]) / (T.door[1] - T.door[0]), 0, 1);
          doorPivot.rotation.y = lerp(0, OPEN_ANGLE, easeInOut(dp));
          if (dp > 0.25) fire();
          inner.intensity = lerp(0, 0.9, clamp(dp * 1.2, 0, 1));
        } else {
          const dp = clamp((e - T.door[0]) / (T.door[1] - T.door[0]), 0, 1);
          doorPivot.rotation.y = lerp(OPEN_ANGLE, 0, easeInOut(dp));
          if (dp > 0.6) fire();
          inner.intensity = lerp(0.9, 0, dp);
          wheel.rotation.z = lerp(Math.PI * 0.75, 0, easeInOut(clamp((e - T.wheel[0]) / (T.wheel[1] - T.wheel[0]), 0, 1)));
          setChains(1 - easeOutCubic(clamp((e - T.chain[0]) / (T.chain[1] - T.chain[0]), 0, 1)));
        }
        render();
        if (e >= T.end) { isOpen = toOpen; applyStatic(isOpen); render(); fire(); try { done && done(); } catch (e2) {} return; }
        raf = requestAnimationFrame(step);
      };
      try { cancelAnimationFrame(raf); } catch (e) {}
      raf = requestAnimationFrame(step);
    }

    function dispose() {
      disposed = true; try { cancelAnimationFrame(raf); } catch (e) {}
      try { scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose()); }); } catch (e) {}
      try { renderer.dispose(); } catch (e) {}
    }

    applyStatic(isOpen);
    // size + first paint (deferred a frame so the canvas has its CSS box)
    requestAnimationFrame(() => { resize(); });
    return { animate, setStatic: (o) => { applyStatic(o); render(); }, resize, dispose, get open() { return isOpen; } };
  }

  window.VaultFx3D = { supported, mount };
})();
