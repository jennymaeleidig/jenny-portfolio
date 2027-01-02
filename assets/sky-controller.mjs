/**
 * The pixelated sky controller, with browser and renderer dependencies injected
 * so renderer fallback, resize, bird-only rebuilds, visibility, reduced motion,
 * and theme transitions can be tested directly.
 */

import { isDark } from "./theme-core.mjs";
import {
  SKY_DEFAULTS,
  TRANSITION_MS,
  createScene,
  frameLayout,
  rebuildSceneBirds,
  transitionMix,
} from "./sky-core.mjs";

async function defaultCreateWebglRenderer(options) {
  const { createWebglRenderer } = await import("./sky-webgl.mjs");
  return createWebglRenderer(options);
}

async function defaultCreateCpuRenderer(options) {
  const { createCpuRenderer } = await import("./sky-renderer.mjs");
  return createCpuRenderer(options);
}

// A visit gets its own sky, and its own birds. Both seeds are chosen once
// per page load, so the field and the birds stay put across internal
// navigation and are only new on a real load. The bird layer mixes its own seed
// with the visit seed, so a new sky never repeats a previous flight.
function defaultRandomSeed() {
  if (globalThis.crypto?.getRandomValues) {
    return globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
  }
  return Math.floor(Math.random() * 0xffffffff);
}

/**
 * @param {object} deps
 * @param {Document} deps.document
 * @param {Window} deps.window
 * @param {Record<string, unknown>} [deps.globalTarget]
 * @param {Performance} [deps.performance]
 * @param {typeof globalThis.requestAnimationFrame} [deps.requestAnimationFrame]
 * @param {typeof globalThis.cancelAnimationFrame} [deps.cancelAnimationFrame]
 * @param {typeof globalThis.setTimeout} [deps.setTimeout]
 * @param {typeof globalThis.clearTimeout} [deps.clearTimeout]
 * @param {typeof globalThis.IntersectionObserver} [deps.IntersectionObserver]
 * @param {typeof globalThis.Event} [deps.Event]
 * @param {typeof createScene} [deps.createScene]
 * @param {((opts: { cols: number, rows: number, cellPx: number, config: typeof SKY_DEFAULTS }) => unknown) | null} [deps.createBirdLayer]
 * @param {typeof rebuildSceneBirds} [deps.rebuildSceneBirds]
 * @param {(opts: { config: typeof SKY_DEFAULTS, context: CanvasRenderingContext2D }) => unknown} [deps.createCpuRenderer]
 * @param {(opts: { canvas: HTMLCanvasElement, config: typeof SKY_DEFAULTS }) => unknown} [deps.createWebglRenderer]
 * @param {() => number} [deps.randomSeed]
 * @param {Partial<typeof SKY_DEFAULTS> | null} [deps.config]
 */
export async function createSkyController({
  document,
  window,
  globalTarget = globalThis,
  performance = window.performance ?? globalThis.performance,
  requestAnimationFrame = typeof window.requestAnimationFrame === "function"
    ? window.requestAnimationFrame.bind(window)
    : globalThis.requestAnimationFrame,
  cancelAnimationFrame = typeof window.cancelAnimationFrame === "function"
    ? window.cancelAnimationFrame.bind(window)
    : globalThis.cancelAnimationFrame,
  setTimeout = typeof window.setTimeout === "function"
    ? window.setTimeout.bind(window)
    : globalThis.setTimeout,
  clearTimeout = typeof window.clearTimeout === "function"
    ? window.clearTimeout.bind(window)
    : globalThis.clearTimeout,
  IntersectionObserver = window.IntersectionObserver,
  Event: EventCtor = window.Event ?? globalThis.Event,
  Element: ElementCtor = window.Element ?? globalThis.Element,
  localStorage = window.localStorage ?? globalThis.localStorage,
  createScene: buildScene = createScene,
  createBirdLayer: buildBirdLayer = null,
  rebuildSceneBirds: rebuildBirdsLayer = rebuildSceneBirds,
  createCpuRenderer: buildCpuRenderer = defaultCreateCpuRenderer,
  createWebglRenderer: buildWebglRenderer = defaultCreateWebglRenderer,
  randomSeed = defaultRandomSeed,
  config: configOverrides = null,
}) {
  const PAUSE_STORAGE_KEY = "sky-paused";

  function readPaused() {
    try {
      return localStorage?.getItem(PAUSE_STORAGE_KEY) === "true";
    } catch {
      return false;
    }
  }

  /** @param {boolean} paused */
  function writePaused(paused) {
    try {
      localStorage?.setItem(PAUSE_STORAGE_KEY, paused ? "true" : "false");
    } catch {
      // A blocked storage keeps the choice for this page session only.
    }
  }

  function toggles() {
    if (typeof document.querySelectorAll !== "function") return [];
    return [
      .../** @type {NodeListOf<HTMLButtonElement>} */ (
        document.querySelectorAll(".sky-toggle")
      ),
    ];
  }

  function hideToggles() {
    for (const control of toggles()) {
      control.hidden = true;
    }
  }

  const config = {
    ...SKY_DEFAULTS,
    seed: randomSeed(),
    birdSeed: randomSeed(),
    ...(configOverrides ?? {}),
  };

  /** @type {HTMLElement | null} */
  const sky = document.querySelector(".sky");
  /** @type {HTMLCanvasElement | null} */
  const canvas = document.querySelector(".sky-canvas");

  if (!sky || !canvas) return null;

  function selectCpuRenderer() {
    try {
      const context =
        typeof canvas.getContext === "function"
          ? canvas.getContext("2d", { alpha: true })
          : null;
      if (context === null) return null;
      const cpu = buildCpuRenderer({ config, context });
      if (cpu && typeof cpu.then === "function") {
        return cpu.then(
          (resolved) => (resolved ? { renderer: resolved, kind: "cpu" } : null),
          () => null,
        );
      }
      return cpu ? { renderer: cpu, kind: "cpu" } : null;
    } catch {
      return null;
    }
  }

  /**
   * Pick the renderer once for this page load. The GPU adapter paints the whole
   * scene in one fragment pass; the CPU adapter stays canonical, backs a levers
   * build, and serves a reader who already prefers reduced motion at load.
   */
  async function selectRenderer() {
    const prefersCpu =
      document.body.hasAttribute("data-sky-levers") ||
      (typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches);

    if (!prefersCpu) {
      try {
        const webgl = await buildWebglRenderer({ canvas, config });
        if (webgl) return { renderer: webgl, kind: "webgl" };
      } catch {
        // Shader compilation, linking, or WebGL setup failed; fall back to 2D.
      }
    }

    return await selectCpuRenderer();
  }

  const selected = await selectRenderer();
  if (selected === null) {
    // No 2D context: show the poster over the gradient. The page is otherwise
    // untouched.
    sky.classList.add("sky--fallback");
    hideToggles();
    document.addEventListener("sky-sync", hideToggles);
    return null;
  }

  let renderer = selected.renderer;
  let rendererKind = selected.kind;

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  let scene = null;
  let dark = isDark(document.documentElement.dataset.theme);
  let userPaused = readPaused();
  // The mix the sky has reached, and the crossing in flight, if any. A
  // crossing is interrupted by taking the current mix as its new origin, so
  // toggling mid-dusk continues from where the sky is.
  let mix = dark ? 1 : 0;
  let flight = null;
  let cellPx = 4;
  let offset = 0;
  let elapsed = 0;
  let lastTime = 0;
  let frame = 0;
  let inView = true;
  let resizeTimer = 0;
  /** @type {IntersectionObserver | null} */
  let observer = null;

  function isPaused() {
    return userPaused || reducedMotion.matches;
  }

  // Drift and twinkle stop when motion is paused; a colour crossing still runs
  // so the sky can fade between palettes in step with the page paper.
  function shouldRunLoop() {
    return (
      Boolean(renderer) &&
      !document.hidden &&
      inView &&
      (!isPaused() || flight !== null)
    );
  }

  function syncToggles() {
    const paused = isPaused();
    for (const control of toggles()) {
      control.hidden = false;
      control.setAttribute("aria-pressed", String(paused));
    }
  }

  function fallback() {
    stop();
    renderer = null;
    rendererKind = "none";
    sky.classList.add("sky--fallback");
    hideToggles();
  }

  function finishCpuFallback(cpu, nextScene, onDone) {
    if (cpu) {
      renderer = cpu.renderer;
      rendererKind = cpu.kind;
      try {
        renderer.setScene(nextScene);
        onDone?.();
        return true;
      } catch {
        fallback();
        return false;
      }
    }
    fallback();
    return false;
  }

  /**
   * Apply a scene to the active renderer. If a WebGL renderer throws during
   * scene upload or shader compilation, fall back to the 2D CPU renderer or to
   * the static poster layer when no 2D context exists.
   *
   * @param {ReturnType<typeof createScene>} nextScene
   * @param {() => void} [onDone]
   */
  function applyScene(nextScene, onDone) {
    if (!renderer) return false;
    try {
      renderer.setScene(nextScene);
      onDone?.();
      return true;
    } catch {
      if (rendererKind === "webgl") {
        const cpu = selectCpuRenderer();
        if (cpu && typeof cpu.then === "function") {
          return cpu.then(
            (resolved) => finishCpuFallback(resolved, nextScene, onDone),
            () => {
              fallback();
              return false;
            },
          );
        }
        return finishCpuFallback(cpu, nextScene, onDone);
      }
      fallback();
      return false;
    }
  }

  function onScreen() {
    const rect = canvas.getBoundingClientRect();
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      rect.bottom > 0 &&
      rect.right > 0 &&
      rect.top < window.innerHeight &&
      rect.left < window.innerWidth
    );
  }

  /** The mix at `now`, ending a finished flight on the way. */
  function mixNow(now) {
    if (!flight) return mix;
    const flown = now - flight.start;
    mix = transitionMix(flight.from, flight.to, flown);
    if (flown >= TRANSITION_MS) flight = null;
    return mix;
  }

  /** Finish a crossing where it was heading, without waiting for the clock. */
  function settle(now, target) {
    mix = target;
    flight = null;
    draw(now);
  }

  function draw(now = performance.now()) {
    if (!scene || !renderer) return;
    renderer.render({
      time: elapsed,
      offset,
      mix: mixNow(now),
    });
  }

  function resize({ force = false } = {}) {
    if (!renderer) return;
    const previousCellPx = cellPx;
    const layout = frameLayout({
      width: window.innerWidth,
      height: window.innerHeight,
      dpr: window.devicePixelRatio || 1,
      cell: config.cell,
    });
    if (
      !force &&
      scene &&
      layout.cols === scene.field.cols &&
      layout.rows === scene.field.rows &&
      layout.cellPx === cellPx
    ) {
      return;
    }
    cellPx = layout.cellPx;

    // The canvas gets an explicit CSS size that is an exact multiple of the
    // block, so its backing is never stretched by a fractional factor.
    canvas.width = layout.cols;
    canvas.height = layout.rows;
    canvas.style.width = `${layout.cols * cellPx}px`;
    canvas.style.height = `${layout.rows * cellPx}px`;

    // Keep the drift continuous across a resize. A mobile URL bar collapsing
    // only changes the height, so the field is unchanged; zeroing here would
    // snap the whole sheet back to the start.
    if (scene && cellPx !== previousCellPx) {
      offset *= previousCellPx / cellPx;
    }

    scene = buildScene({
      config,
      cols: layout.cols,
      rows: layout.rows,
      cellPx,
      pannable: document.body.hasAttribute("data-sky-levers"),
    });
    return applyScene(scene, draw);
  }

  // A bird lever resizes or reseeds only the bird layer. The noise field, the
  // star layer, the offsets and the renderer's surface keep their identities,
  // so tuning a bird never re-rolls the clouds or the stars.
  function rebuildBirds() {
    if (!scene || !renderer) return;
    scene = buildBirdLayer
      ? {
          ...scene,
          birdLayer: buildBirdLayer({
            cols: canvas.width,
            rows: canvas.height,
            cellPx,
            config,
          }),
        }
      : rebuildBirdsLayer(scene, { config, cellPx });
    return applyScene(scene, draw);
  }

  function stop() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    lastTime = 0;
  }

  function tick(now) {
    frame = 0;
    if (!shouldRunLoop()) return;
    if (!lastTime) lastTime = now;

    const delta = now - lastTime;
    if (delta < 1000 / config.maxFps - 1.5) {
      frame = requestAnimationFrame(tick);
      return;
    }

    lastTime = now;
    if (!isPaused()) {
      elapsed += delta / 1000;
      offset += (config.speed * delta) / 1000 / cellPx;
    }
    frame = requestAnimationFrame(tick);
    draw(now);
    if (!shouldRunLoop()) stop();
  }

  // Losing the GPU context stops the loop; restoring it rebuilds the scene
  // through the resize path, which re-uploads every static texture. The
  // seeds live outside the adapter, so the restored sky is the same sky.
  const onContextLost = (event) => {
    event.preventDefault();
    stop();
  };
  const onContextRestored = () => {
    resize({ force: true });
    start();
  };
  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);

  function start() {
    stop();
    if (!renderer) return;
    if (!shouldRunLoop()) {
      draw();
      return;
    }
    frame = requestAnimationFrame(tick);
  }

  const onVisibilityChange = () => {
    if (document.hidden) stop();
    else start();
  };
  document.addEventListener("visibilitychange", onVisibilityChange);

  if (typeof IntersectionObserver === "function") {
    observer = new IntersectionObserver(
      (entries) => {
        // A fixed canvas can report zero intersection in some browsers while
        // still filling the viewport, so confirm against its box.
        inView = entries.some((entry) => entry.isIntersecting) || onScreen();
        if (inView) start();
        else stop();
      },
      { threshold: 0 },
    );
    observer.observe(canvas);
  }

  // Turning reduced motion on stops the drift, but an in-flight colour
  // crossing finishes as a crossfade, in step with the page tokens.
  const onMotionChange = () => {
    syncToggles();
    start();
  };
  reducedMotion.addEventListener("change", onMotionChange);

  // Delegated click handling for both header and footer sky motion toggles.
  // Pausing mid-flight freezes the drift while any active theme crossing
  // finishes as a crossfade.
  const onClick = (event) => {
    if (typeof ElementCtor !== "function") return;
    if (!(event.target instanceof ElementCtor)) return;
    const control = event.target.closest(".sky-toggle");
    if (!control) return;
    event.preventDefault();
    if (reducedMotion.matches) {
      syncToggles();
      return;
    }
    userPaused = !userPaused;
    writePaused(userPaused);
    syncToggles();
    if (shouldRunLoop()) start();
    else stop();
  };
  document.addEventListener("click", onClick);
  document.addEventListener("sky-sync", syncToggles);

  // The palette strip flips the theme without touching the field or the
  // seed; the clouds cross from one ramp to the other, and stars fade in
  // with the darkening clear band. The crossing takes the wheel's own turn
  // time, so the sky and the strip finish as one gesture. Reduced motion and
  // a paused sky still cross as a colour blend, like the page paper; only a
  // hidden tab or a sky out of view resolves the crossing in one frame.
  const onThemeChange = () => {
    const next = isDark(document.documentElement.dataset.theme);
    if (next === dark) return;
    dark = next;

    const target = dark ? 1 : 0;
    const now = performance.now();
    if (document.hidden || !inView) {
      settle(now, target);
      return;
    }

    // The palette strip stamps its wheel's clock in a frame callback, not in
    // the click handler, and the token fade likewise begins at the next
    // style change. One frame of wait puts the three on the same clock.
    requestAnimationFrame(() => {
      const startedAt = performance.now();
      if (document.hidden || !inView) {
        settle(startedAt, target);
        return;
      }
      flight = { from: mixNow(startedAt), to: target, start: startedAt };
      start();
    });
  };
  document.addEventListener("themechange", onThemeChange);

  const onResize = () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resize();
      start();
    }, 120);
  };
  window.addEventListener("resize", onResize);

  // Development only. A build made with SKY_LEVERS=1 marks <body> and loads
  // assets/sky-levers.mjs, which needs the live config and a way to repaint.
  // Without the attribute nothing is published, so a production page has no
  // handle on the sky at all.
  if (document.body.hasAttribute("data-sky-levers")) {
    globalTarget.skyLevers = {
      config,
      redraw: draw,
      rebuild: () => resize({ force: true }),
      rebuildBirds,
      restart: start,
    };
    if (typeof document.dispatchEvent === "function") {
      document.dispatchEvent(new EventCtor("skyleversready"));
    }
  }

  syncToggles();
  await resize();
  start();

  function destroy() {
    stop();
    clearTimeout(resizeTimer);
    observer?.disconnect?.();
    canvas.removeEventListener("webglcontextlost", onContextLost);
    canvas.removeEventListener("webglcontextrestored", onContextRestored);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    reducedMotion.removeEventListener("change", onMotionChange);
    document.removeEventListener("click", onClick);
    document.removeEventListener("sky-sync", syncToggles);
    document.removeEventListener("themechange", onThemeChange);
    window.removeEventListener("resize", onResize);
  }

  return {
    config,
    draw,
    resize,
    rebuildBirds,
    start,
    stop,
    destroy,
    get rendererKind() {
      return rendererKind;
    },
  };
}
