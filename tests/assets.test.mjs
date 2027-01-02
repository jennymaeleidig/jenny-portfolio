// The paper and the sky: CSS, palette, font and the built assets
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { DARK, LIGHT } from "../assets/theme-core.mjs";
import { PERSPECTIVE } from "../assets/wheel-core.mjs";
import { TRANSITION_MS } from "../assets/sky-core.mjs";
import { createSkyController } from "../assets/sky-controller.mjs";
import { FakeElement, FakeEvent, createBrowserEnv } from "./support/dom.mjs";
import {
  POSTER,
  NOTCH_TOKENS,
  TOKENS,
  build,
  contrast,
  isRedirectPage,
  posterHash,
  root,
  sharedSite,
  walk,
  withTempDir,
} from "./support/site.mjs";

async function setupSky({
  levers = false,
  reducedMotion = false,
  dark = false,
  has2dContext = true,
  createWebglRenderer = () => null,
  createCpuRenderer = null,
  createScene = null,
  createBirdLayer = null,
} = {}) {
  const env = createBrowserEnv({ reducedMotion });
  if (dark) env.document.documentElement.dataset.theme = DARK;
  if (levers) env.document.body.setAttribute("data-sky-levers", "");

  const sky = new FakeElement("div", { className: "sky" });
  const canvas = new FakeElement("canvas", {
    className: "sky-canvas",
    getContext: (type) => {
      if (type === "2d" && has2dContext) {
        return {
          createImageData: (w, h) => ({
            data: new Uint8ClampedArray(w * h * 4),
          }),
          putImageData: () => {},
        };
      }
      return null;
    },
  });
  sky.append(canvas);
  env.document.body.append(sky);

  const globalTarget = {};
  const scenes = [];
  const renders = [];
  const makeFakeRenderer = (name) => ({
    name,
    setScene(scene) {
      scenes.push(scene);
    },
    render(state) {
      renders.push(state);
    },
  });

  const controller = await createSkyController({
    document: env.document,
    window: env.window,
    globalTarget,
    performance: env.window.performance,
    requestAnimationFrame: env.window.requestAnimationFrame,
    cancelAnimationFrame: env.window.cancelAnimationFrame,
    setTimeout: env.window.setTimeout,
    clearTimeout: env.window.clearTimeout,
    IntersectionObserver: env.window.IntersectionObserver,
    Event: FakeEvent,
    randomSeed: () => 42,
    createWebglRenderer,
    createCpuRenderer: createCpuRenderer ?? (() => makeFakeRenderer("cpu")),
    ...(createScene ? { createScene } : {}),
    ...(createBirdLayer ? { createBirdLayer } : {}),
  });

  return { env, sky, canvas, globalTarget, scenes, renders, controller };
}

test("a SKY_LEVERS=1 build carries the levers on every page", (t) => {
  const dist = withTempDir(t, "portfolio-levers-");
  build(dist, { SKY_LEVERS: "1" });

  const pages = walk(dist).filter(
    (path) => path.endsWith(".html") && !isRedirectPage(path),
  );
  assert.ok(pages.length > 0, "the development build emits pages");

  for (const file of pages) {
    const html = readFileSync(file, "utf8");
    assert.match(
      html,
      /<body data-sky-levers>/,
      `${relative(root, file)} marks the body`,
    );
    assert.match(
      html,
      /<script type="module" src="\/assets\/sky-levers\.mjs"><\/script>/,
      `${relative(root, file)} loads the panel after the sky`,
    );
  }

  const levers = readFileSync(join(dist, "assets", "sky-levers.mjs"), "utf8");
  for (const key of [
    "cell",
    "scale",
    "tones",
    "gain",
    "speed",
    "falloff",
    "dither",
    "sky",
    "stark",
    "evolve",
    "evolveSpeed",
    "warp",
    "warpSpeed",
    "starCell",
    "starDensity",
    "starMedium",
    "starLarge",
    "starYellow",
    "starBright",
    "starDither",
    "starTwinkle",
    "starTwinkleSpeed",
    "starTwinkleSize",
  ]) {
    assert.match(levers, new RegExp(`key: "${key}"`), `${key} has a lever`);
  }

  // The ship set is deliberately short: on/off and count, scale and speed per
  // layer. Deeper bird layer values stay in SKY_DEFAULTS.
  const birdLayerKeys = [...levers.matchAll(/key: "([^"]+)"/g)]
    .map((match) => match[1])
    .filter((key) => key === "birds" || /^l[12]/.test(key))
    .sort();
  assert.deepEqual(birdLayerKeys, [
    "birds",
    "l1Count",
    "l1Scale",
    "l1Speed",
    "l2Count",
    "l2Scale",
    "l2Speed",
  ]);

  // Every bird lever takes the bird-only path, and that path rebuilds the
  // bird layer alone: no scene, field, star or canvas reallocation.
  assert.match(levers, /birds: true/);
  assert.match(levers, /controller\.rebuildBirds\(\)/);
});

test("rebuildBirds updates only birdLayer without rebuilding field or starLayer", async () => {
  let sceneCalls = 0;
  let birdCalls = 0;
  const field = { id: "field" };
  const starLayer = { id: "stars" };
  const initialBirds = { id: "birds-1" };
  const updatedBirds = { id: "birds-2" };

  const { scenes, renders, controller } = await setupSky({
    levers: true,
    createScene: () => {
      sceneCalls += 1;
      return { field, starLayer, birdLayer: initialBirds, offsetY: 0 };
    },
    createBirdLayer: () => {
      birdCalls += 1;
      return updatedBirds;
    },
  });

  assert.equal(sceneCalls, 1);
  assert.equal(scenes.length, 1);
  const rendersBefore = renders.length;

  controller.rebuildBirds();

  assert.equal(sceneCalls, 1, "createScene is not called again");
  assert.equal(birdCalls, 1, "createBirdLayer is called once");
  assert.equal(
    scenes.length,
    2,
    "renderer.setScene receives the updated scene",
  );
  assert.equal(scenes[1].field, field, "field keeps its identity");
  assert.equal(scenes[1].starLayer, starLayer, "starLayer keeps its identity");
  assert.equal(scenes[1].birdLayer, updatedBirds, "birdLayer is replaced");
  assert.equal(renders.length, rendersBefore + 1, "sky redraws after rebuild");
});

test("resize skips unchanged layouts, forces rebuild on restore/levers, and passes pannable", async () => {
  const prodOptions = [];
  const prod = await setupSky({
    levers: false,
    createScene: (opts) => {
      prodOptions.push(opts);
      return {
        field: { cols: opts.cols, rows: opts.rows },
        starLayer: {},
        birdLayer: {},
        offsetY: 0,
      };
    },
  });

  assert.equal(prodOptions.length, 1);
  assert.equal(prodOptions[0].pannable, false);

  // Calling resize with unchanged dimensions is a no-op.
  prod.controller.resize();
  assert.equal(
    prodOptions.length,
    1,
    "unchanged layout does not rebuild the scene",
  );

  // webglcontextrestored forces a rebuild even when dimensions are unchanged.
  prod.canvas.dispatchEvent(new FakeEvent("webglcontextrestored"));
  assert.equal(
    prodOptions.length,
    2,
    "webglcontextrestored forces a scene rebuild",
  );
  prod.controller.destroy();

  const devOptions = [];
  const dev = await setupSky({
    levers: true,
    createScene: (opts) => {
      devOptions.push(opts);
      return {
        field: { cols: opts.cols, rows: opts.rows },
        starLayer: {},
        birdLayer: {},
        offsetY: 0,
      };
    },
  });

  assert.equal(devOptions.length, 1);
  assert.equal(devOptions[0].pannable, true);

  // skyLevers.rebuild forces a rebuild even when dimensions are unchanged.
  dev.globalTarget.skyLevers.rebuild();
  assert.equal(
    devOptions.length,
    2,
    "skyLevers.rebuild forces a scene rebuild",
  );
  dev.controller.destroy();
});

test("WebGL shader or setScene errors fall back to the 2D CPU renderer or sky--fallback", async () => {
  // 1. Throwing createWebglRenderer falls back to 2D CPU renderer when available.
  const cpuFallback = await setupSky({
    createWebglRenderer: () => {
      throw new Error("shader compile error");
    },
    has2dContext: true,
  });
  assert.notEqual(cpuFallback.controller, null);
  assert.equal(cpuFallback.controller.rendererKind, "cpu");
  assert.equal(cpuFallback.sky.classList.contains("sky--fallback"), false);
  assert.equal(cpuFallback.scenes.length, 1);

  // 2. Throwing createWebglRenderer with no 2D context applies sky--fallback.
  const noContextFallback = await setupSky({
    createWebglRenderer: () => {
      throw new Error("shader link error");
    },
    has2dContext: false,
  });
  assert.equal(noContextFallback.controller, null);
  assert.equal(noContextFallback.sky.classList.contains("sky--fallback"), true);

  // 3. Throwing WebGL renderer.setScene() falls back to 2D CPU renderer.
  const setSceneCpuFallback = await setupSky({
    createWebglRenderer: () => ({
      setScene() {
        throw new Error("WebGL shader upload failed");
      },
      render() {},
    }),
    has2dContext: true,
  });
  assert.notEqual(setSceneCpuFallback.controller, null);
  assert.equal(setSceneCpuFallback.controller.rendererKind, "cpu");
  assert.equal(
    setSceneCpuFallback.sky.classList.contains("sky--fallback"),
    false,
  );
  assert.equal(setSceneCpuFallback.scenes.length, 1);
  assert.equal(setSceneCpuFallback.renders.length, 1);

  // 4. Throwing WebGL renderer.setScene() with no 2D context applies sky--fallback.
  const setSceneNoContext = await setupSky({
    createWebglRenderer: () => ({
      setScene() {
        throw new Error("WebGL shader upload failed");
      },
      render() {},
    }),
    has2dContext: false,
  });
  assert.equal(setSceneNoContext.sky.classList.contains("sky--fallback"), true);
  assert.equal(setSceneNoContext.env.pendingAnimationFrames(), 0);
});

test("the committed posters are static frames of the current sky", () => {
  assert.notEqual(posterHash(LIGHT), posterHash(DARK));

  for (const [theme, file] of [
    [LIGHT, "sky-poster.svg"],
    [DARK, "sky-poster-dark.svg"],
  ]) {
    const svg = readFileSync(join(root, "assets", file), "utf8");

    assert.match(
      svg,
      new RegExp(`sha256:${posterHash(theme)} cell:${POSTER.cellPx}`),
      `${file} matches the ${theme} frame`,
    );

    const [, base64] = svg.match(/base64,([A-Za-z0-9+/=]+)/) ?? [];
    assert.ok(base64, `${file} embeds its PNG frame`);

    const png = Buffer.from(base64, "base64");
    assert.equal(png.subarray(1, 4).toString("ascii"), "PNG");
    assert.equal(
      png.readUInt32BE(16),
      POSTER.cols,
      `${file} is the shipped width`,
    );
    assert.equal(
      png.readUInt32BE(20),
      POSTER.rows,
      `${file} is the shipped height`,
    );
  }
});

test("the sky starts its crossing on the wheel's clock", async () => {
  const { env, renders, controller } = await setupSky({ dark: false });

  // Initial render is light (mix = 0).
  assert.equal(renders[renders.length - 1].mix, 0);

  // Flip theme to dark and dispatch themechange at t = 10.
  env.setTime(10);
  env.document.documentElement.dataset.theme = DARK;
  env.document.dispatchEvent(new FakeEvent("themechange"));

  // Flight has not started yet; drawing at t = 40 still renders mix = 0.
  env.setTime(40);
  controller.draw(40);
  assert.equal(
    renders[renders.length - 1].mix,
    0,
    "the flight is not stamped synchronously in the event handler",
  );

  // Flushing the rAF callback at t = 50 stamps startedAt = 50.
  env.flushAnimationFrame(50);

  // Drawing halfway through TRANSITION_MS interpolates between 0 and 1.
  controller.draw(50 + TRANSITION_MS / 2);
  const midMix = renders[renders.length - 1].mix;
  assert.ok(
    midMix > 0 && midMix < 1,
    `halfway through the crossing mix is between 0 and 1 (got ${midMix})`,
  );

  // Drawing at or after 50 + TRANSITION_MS reaches dark (mix = 1).
  controller.draw(50 + TRANSITION_MS);
  assert.equal(renders[renders.length - 1].mix, 1);

  // Under reduced motion the crossing still runs as a colour blend while
  // the drift stays frozen.
  env.setTime(500);
  env.motionQuery().setMatches(true);
  delete env.document.documentElement.dataset.theme;
  env.document.dispatchEvent(new FakeEvent("themechange"));
  env.setTime(510);
  env.flushAnimationFrame(510);
  const driftBefore = renders[renders.length - 1].time;
  controller.draw(510 + TRANSITION_MS / 2);
  const reducedMid = renders[renders.length - 1];
  assert.ok(
    reducedMid.mix > 0 && reducedMid.mix < 1,
    `reduced motion crosses smoothly (got ${reducedMid.mix})`,
  );
  assert.equal(reducedMid.time, driftBefore, "reduced motion freezes drift");
  controller.draw(510 + TRANSITION_MS);
  assert.equal(renders[renders.length - 1].mix, 0);
});

describe("built site", () => {
  let output;
  let htmlFiles;
  let siteCss;

  before(async () => {
    ({ output, htmlFiles, siteCss } = await sharedSite());
  });

  test("the sky sits behind the sheet with its poster and gradient fallbacks", () => {
    const home = readFileSync(join(output, "index.html"), "utf8");

    assert.match(home, /<div class="sky" aria-hidden="true">/);
    assert.match(home, /<canvas class="sky-canvas"><\/canvas>/);
    assert.match(
      home,
      /<noscript><img[^>]*class="sky-poster"[^>]*src="\/assets\/sky-poster\.svg"[^>]*><\/noscript>/,
    );
    assert.match(
      home,
      /<script type="module" src="\/assets\/sky\.js"><\/script>/,
    );

    assert.match(
      siteCss,
      /\.sky\s*\{[^}]*position:\s*fixed;[^}]*z-index:\s*-1;/s,
    );
    assert.match(
      siteCss,
      /\.sky\s*\{[^}]*linear-gradient\(180deg, var\(--sky-1\)/s,
    );
    assert.match(
      siteCss,
      /\.sky-canvas\s*\{[^}]*image-rendering:\s*pixelated/s,
    );
    assert.match(
      siteCss,
      /\.sky--fallback\s*\{[^}]*url\("\/assets\/sky-poster\.svg"\)/s,
    );
    assert.match(
      siteCss,
      /:root\[data-theme="dark"\] \.sky--fallback::after\s*\{[^}]*url\("\/assets\/sky-poster-dark\.svg"\)/s,
      "the dark fallback crossfades to the dark poster",
    );
    assert.match(
      siteCss,
      /\.sky--fallback\s+\.sky-canvas[^{]*\{[^}]*display:\s*none/s,
    );

    for (const asset of [
      "sky.js",
      "sky-core.mjs",
      "sky-poster.svg",
      "sky-poster-dark.svg",
      "theme.js",
      "theme-core.mjs",
      "wheel-core.mjs",
      "nav.js",
    ]) {
      assert.equal(
        statSync(join(output, "assets", asset)).isFile(),
        true,
        `${asset} is emitted`,
      );
    }
  });

  test("the sky's levers are development-only, never emitted", async () => {
    const home = readFileSync(join(output, "index.html"), "utf8");

    assert.doesNotMatch(
      home,
      /sky-levers/,
      "no production page points at the panel",
    );
    assert.equal(
      existsSync(join(output, "assets", "sky-levers.mjs")),
      false,
      "the panel is not emitted without the flag",
    );

    const prod = await setupSky({ levers: false });
    assert.equal(
      prod.globalTarget.skyLevers,
      undefined,
      "without data-sky-levers nothing is published globally",
    );

    let leversReadyEvents = 0;
    const devEnv = createBrowserEnv();
    devEnv.document.body.setAttribute("data-sky-levers", "");
    devEnv.document.addEventListener("skyleversready", () => {
      leversReadyEvents += 1;
    });
    const devSky = new FakeElement("div", { className: "sky" });
    const devCanvas = new FakeElement("canvas", {
      className: "sky-canvas",
      getContext: (type) => (type === "2d" ? {} : null),
    });
    devSky.append(devCanvas);
    devEnv.document.body.append(devSky);
    const devGlobal = {};
    await createSkyController({
      document: devEnv.document,
      window: devEnv.window,
      globalTarget: devGlobal,
      Event: FakeEvent,
      randomSeed: () => 42,
      createCpuRenderer: () => ({ setScene() {}, render() {} }),
    });
    assert.equal(typeof devGlobal.skyLevers?.rebuildBirds, "function");
    assert.equal(typeof devGlobal.skyLevers?.redraw, "function");
    assert.equal(typeof devGlobal.skyLevers?.rebuild, "function");
    assert.equal(typeof devGlobal.skyLevers?.restart, "function");
    assert.equal(
      leversReadyEvents,
      1,
      "skyleversready is dispatched once when data-sky-levers is present",
    );
  });

  function staticLocalImports(file) {
    const source = readFileSync(file, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/[^\n]*/g, "");
    const specifiers = new Set();
    for (const match of source.matchAll(
      /(?:^|\n)\s*(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?["'](\.\/[^"']+)["']/g,
    )) {
      specifiers.add(match[1].slice(2));
    }
    return [...specifiers];
  }

  function entryModuleGraph(entries) {
    const seen = new Set();
    const queue = [...entries];
    while (queue.length > 0) {
      const mod = queue.shift();
      if (seen.has(mod)) continue;
      seen.add(mod);
      for (const dep of staticLocalImports(join(root, "assets", mod))) {
        if (!seen.has(dep)) queue.push(dep);
      }
    }
    return [...seen].sort();
  }

  test("every page preloads the shared static module graph and lazy-loads sky renderers", () => {
    const skyControllerSource = readFileSync(
      join(root, "assets", "sky-controller.mjs"),
      "utf8",
    );
    const skyStaticImports = staticLocalImports(join(root, "assets", "sky.js"));
    assert.equal(
      skyStaticImports.includes("sky-renderer.mjs"),
      false,
      "sky.js does not statically import sky-renderer.mjs",
    );
    assert.equal(
      skyStaticImports.includes("sky-webgl.mjs"),
      false,
      "sky.js does not statically import sky-webgl.mjs",
    );
    assert.match(
      skyControllerSource,
      /import\("\.\/sky-webgl\.mjs"\)/,
      "sky-controller.mjs dynamically imports the WebGL renderer",
    );
    assert.match(
      skyControllerSource,
      /import\("\.\/sky-renderer\.mjs"\)/,
      "sky-controller.mjs dynamically imports the CPU renderer",
    );

    const expectedGraph = entryModuleGraph(["sky.js", "theme.js", "nav.js"]);
    for (const lazy of [
      "sky-renderer.mjs",
      "sky-webgl.mjs",
      "sky-levers.mjs",
    ]) {
      assert.equal(
        expectedGraph.includes(lazy),
        false,
        `${lazy} is excluded from the static entry module graph`,
      );
    }

    for (const mod of expectedGraph) {
      assert.equal(
        statSync(join(output, "assets", mod)).isFile(),
        true,
        `preloaded module ${mod} is emitted`,
      );
    }

    assert.ok(htmlFiles.length > 0, "the build emits non-redirect HTML pages");
    for (const file of htmlFiles) {
      const html = readFileSync(file, "utf8");
      const head = html.match(/<head>([\s\S]*?)<\/head>/)?.[1] ?? "";
      const preloads = [
        ...head.matchAll(
          /<link rel="modulepreload" href="\/assets\/([^"]+)">/g,
        ),
      ].map((match) => match[1]);

      assert.equal(
        preloads.length,
        new Set(preloads).size,
        `${relative(root, file)} has no duplicate modulepreload links`,
      );
      assert.deepEqual(
        [...preloads].sort(),
        expectedGraph,
        `${relative(root, file)} preloads the exact static entry module graph`,
      );
    }
  });

  test("the share card is the poster, unwrapped for a link preview", () => {
    const svg = readFileSync(join(root, "assets", "sky-poster.svg"), "utf8");
    const [, base64] = svg.match(/base64,([A-Za-z0-9+/=]+)/) ?? [];
    assert.ok(base64, "the poster embeds its PNG frame");

    const card = readFileSync(join(output, "assets", "sky-poster.png"));
    assert.deepEqual(
      card,
      Buffer.from(base64, "base64"),
      "the card equals the poster's embedded PNG",
    );

    const width = card.readUInt32BE(16);
    const height = card.readUInt32BE(20);
    const home = readFileSync(join(output, "index.html"), "utf8");
    assert.match(
      home,
      new RegExp(`<meta property="og:image:width" content="${width}">`),
      "the card declares the width it ships",
    );
    assert.match(
      home,
      new RegExp(`<meta property="og:image:height" content="${height}">`),
      "the card declares the height it ships",
    );
  });

  test("the stylesheet is a fork with the grid and both palettes", () => {
    assert.match(siteCss, /--line-height:\s*1\.5rem/);
    assert.match(siteCss, /--column:\s*80ch/);
    assert.match(siteCss, /:root\s*\{[^}]*color-scheme:\s*light/s);
    assert.match(
      siteCss,
      /:root\[data-theme="dark"\]\s*\{[^}]*color-scheme:\s*dark/s,
    );
    assert.match(siteCss, /@supports \(width: calc\(round\(down/);
    assert.match(siteCss, /\.grid/);
    assert.match(siteCss, /:focus-visible\s*\{[^}]*outline:/);
    assert.match(siteCss, /font-display:\s*block/);

    assert.doesNotMatch(siteCss, /@import/);
    assert.doesNotMatch(siteCss, /prefers-color-scheme/);
    assert.doesNotMatch(siteCss, /\.debug/);
    assert.doesNotMatch(siteCss, /font-display:\s*swap/);
  });

  test("the sheet insets its content from its own border", () => {
    assert.match(
      siteCss,
      /\.sheet\s*\{[^}]*padding:\s*var\(--sheet-pad-y\) var\(--sheet-pad-x\)/s,
    );
    assert.match(siteCss, /\.sheet\s*\{[^}]*--sheet-pad-x:\s*3ch/s);
    const printIndex = siteCss.indexOf("@media print");
    assert.ok(printIndex >= 0, "site.css defines a @media print block");
    const print = siteCss.slice(printIndex);
    assert.match(
      print,
      /:root,\s*\n\s*:root\[data-theme="dark"\]\s*\{[^}]*color-scheme:\s*light/s,
      "print tells the UA to use the light scheme",
    );
    assert.match(
      print,
      /\.sheet\s*\{[^}]*padding:\s*0/s,
      "print drops the sheet padding",
    );
  });

  test("the featured grid caps at three columns and collapses on a narrow viewport", () => {
    assert.match(siteCss, /\.grid\s*\{[^}]*--grid-cells:\s*1/s);
    assert.match(
      siteCss,
      /\.featured\s*\{[^}]*align-items:\s*stretch/s,
      "cards in a row share one height so the closing rules sit square",
    );
    assert.match(
      siteCss,
      /\.card\s*\{[^}]*border-top:/s,
      "each card opens on the light rule",
    );
    assert.match(
      siteCss,
      /\.card:nth-child\(-n \+ 3\)\s*\{\s*border-top:\s*0/,
      "the first row opens without a rule under the tagline",
    );
    assert.doesNotMatch(
      siteCss,
      /\.card\s*\{[^}]*border-bottom:/s,
      "a card does not rule off its own bottom",
    );
    assert.match(
      siteCss,
      /\.primary-links:last-child,\s*\n\.career-section > :last-child,\s*\n\.catalogue tbody tr:last-child > \*/,
      "a ruled run never closes on a rule of its own",
    );
    assert.match(
      siteCss,
      /\.grid:has\(> :nth-child\(3\)\)\s*\{\s*--grid-cells:\s*3/,
    );
    assert.doesNotMatch(siteCss, /:nth-child\([4-9]\)\)\s*\{\s*--grid-cells/);
    assert.match(
      siteCss,
      /@media screen and \(max-width: 760px\)\s*\{\s*\.grid > \*\s*\{\s*flex-basis:\s*100%/s,
    );
    assert.match(
      siteCss,
      /@media screen and \(max-width: 760px\)\s*\{[\s\S]*?\.card:first-child\s*\{\s*border-top:\s*0/s,
      "the single-column run also opens without a rule",
    );
  });

  test("the catalogue and the header stay readable on a narrow viewport", () => {
    assert.match(
      siteCss,
      /@media screen and \(max-width: 560px\)\s*\{[\s\S]*?\.site-header\s*\{[^}]*flex-direction:\s*column/s,
    );
    assert.match(
      siteCss,
      /@media screen and \(max-width: 640px\)\s*\{[\s\S]*?\.catalogue thead\s*\{\s*display:\s*none/s,
    );
    assert.match(
      siteCss,
      /@media screen and \(max-width: 640px\)\s*\{[\s\S]*?\.catalogue td\s*\{[^}]*display:\s*block/s,
    );
    assert.match(
      siteCss,
      /@media screen and \(max-width: 640px\)\s*\{[\s\S]*?\.catalogue tr:last-child\s*\{\s*border-bottom:\s*0/s,
      "the last catalogue row never closes the run on a rule",
    );
  });

  test("every page runs the palette strip in its header and its footer", () => {
    const strip =
      /<button class="palette-strip" type="button" aria-pressed="false" aria-label="Dark theme" title="Dark theme">((?:<span><\/span>){7})<\/button>/;

    for (const file of htmlFiles) {
      const html = readFileSync(file, "utf8");
      const header =
        html.match(/<header class="site-header">[\s\S]*?<\/header>/)?.[0] ?? "";
      const footer =
        html.match(/<footer class="site-footer">[\s\S]*?<\/footer>/)?.[0] ?? "";
      assert.match(
        header,
        strip,
        `${relative(root, file)} header runs the strip`,
      );
      assert.match(
        footer,
        strip,
        `${relative(root, file)} footer runs the strip`,
      );
    }

    assert.match(
      siteCss,
      /\.palette-strip\s*\{[^}]*display:\s*flex[^}]*flex-wrap:\s*nowrap/s,
      "the strip is one row that never wraps",
    );
    assert.match(
      siteCss,
      /\.palette-strip\s*\{[^}]*position:\s*absolute[^}]*right:\s*var\(--sheet-pad-x\)/s,
      "the strip is set into the paper, inset the same as the header and footer",
    );
    assert.match(
      siteCss,
      /\.palette-strip\s*\{[^}]*appearance:\s*none[^}]*cursor:\s*pointer/s,
      "the strip is a button reset with a pointer",
    );
    assert.match(
      siteCss,
      /\.sheet\s*\{[^}]*position:\s*relative/s,
      "the sheet anchors the strip",
    );
    assert.match(
      siteCss,
      /\.site-header \.palette-strip\s*\{\s*top:\s*calc\(var\(--notch-inset-y\)[^;]*\)/s,
      "the header strip sits on the header's text line, less its tap padding",
    );
    assert.match(
      siteCss,
      /\.site-footer \.palette-strip\s*\{[^}]*bottom:\s*calc\(var\(--notch-inset-y\)[^;]*\)/s,
      "the footer strip sits on the footer's text line, less its tap padding",
    );
    // The squares are smaller than the touch minimum, so the button's padding
    // grows the hit box around them and the anchors above cancel it out; the
    // squares stay on the text line, and the wheel, centred on the box, stays
    // centred on them.
    assert.match(
      siteCss,
      /\.palette-strip\s*\{[^}]*--strip-tap-pad:\s*max\(0px,\s*\(24px - var\(--notch-size\)\) \/ 2\)/s,
      "the strip pads its box out to the 24px touch minimum",
    );
    assert.match(
      siteCss,
      /\.palette-strip\s*\{[^}]*padding:\s*var\(--strip-tap-pad\) 0/s,
      "the strip's padding is vertical, so the wheel keeps the box's centre",
    );
    assert.match(
      siteCss,
      /\.site-footer \.palette-strip\s*\{[^}]*left:\s*var\(--sheet-pad-x\)[^}]*flex-direction:\s*row-reverse/s,
      "the footer strip hangs off the left edge, deep blue first",
    );
    assert.match(
      siteCss,
      /\.palette-strip > \*:not\(\.wheel-viewport\)\s*\{[^}]*width:\s*var\(--notch-size\)[^}]*height:\s*var\(--notch-size\)/s,
      "every static square is 1x1 and the wheel viewport is excluded",
    );
    // A narrow sheet cannot hold the menu and the strip on one line, so the
    // menu and the footer's line justify and hold one line, and the strip moves
    // under it as a band inset to the sheet's content width: the squares keep
    // their size and spread across the band, so the wheel lays its notches out
    // at the row's pitch rather than at the square's edge.
    const narrow =
      siteCss.match(
        /@media screen and \(max-width: 560px\) \{[\s\S]*?\n\}/,
      )?.[0] ?? "";
    assert.match(
      narrow,
      /\.site-header nav\s*\{[^}]*flex-wrap:\s*nowrap[^}]*justify-content:\s*space-between/s,
      "the narrow menu justifies and holds one line",
    );
    assert.match(
      narrow,
      /\.site-footer\s*\{[^}]*justify-content:\s*space-between/s,
      "the narrow footer's line justifies",
    );
    assert.doesNotMatch(
      narrow,
      /\.site-footer\s*\{[^}]*flex-wrap:\s*nowrap/s,
      "the footer keeps wrapping, or its band cannot claim a row of its own",
    );
    assert.match(
      narrow,
      /\.site-footer a,\s*\.site-footer \.site-separator,\s*\.site-footer \.site-location\s*\{[^}]*white-space:\s*nowrap/s,
      "the footer's pieces stay whole, so its row is one line",
    );
    assert.match(
      narrow,
      /\.site-footer a\s*\{\s*margin-left:\s*0/s,
      "the footer's email drops the auto margin so the line spreads evenly",
    );
    assert.match(
      narrow,
      /\.palette-strip\s*\{[^}]*position:\s*relative[^}]*justify-content:\s*space-between/s,
      "the narrow squares keep their size and spread across the band",
    );
    assert.doesNotMatch(
      narrow,
      /\.palette-strip\s*\{[^}]*position:\s*static/s,
      "the narrow strip still anchors the wheel's viewport, so the turn happens in the band",
    );
    assert.match(
      siteCss,
      /@media screen and \(max-width: 560px\)\s*\{[\s\S]*?--notch-size:\s*1rem/s,
      "the mobile strip keeps its 16 px square",
    );
    assert.match(
      narrow,
      /\.site-header \.palette-strip\s*\{[^}]*inset:\s*auto/s,
      "the header band clears the desktop offsets instead of inheriting them",
    );
    assert.match(
      narrow,
      /\.site-footer \.palette-strip\s*\{[^}]*inset:\s*auto[^}]*order:\s*-1[^}]*flex:\s*0 0 100%/s,
      "the footer's band clears the offsets and holds its own unshrunken line above the footer's own",
    );
    assert.doesNotMatch(
      narrow,
      /\.palette-strip\s*\{[^}]*margin-inline/s,
      "the narrow band is inset to the sheet's content width, not bled to the paper's edge",
    );
    const sheetBlock = siteCss.match(/\.sheet\s*\{([^}]*)\}/s)?.[1] ?? "";
    assert.match(
      sheetBlock,
      /--sheet-font-size:/,
      "the sheet names its own font size",
    );
    assert.doesNotMatch(
      sheetBlock,
      /(^|;|\s)font-size:/,
      "the sheet does not set its size, so print's 8pt still reaches it",
    );
    assert.match(
      siteCss,
      /\.palette-strip\s*\{[^}]*font-size:\s*var\(--sheet-font-size\)/s,
      "the strip measures its inset in the sheet's font, so its edge lands on the text's",
    );
    assert.match(
      siteCss,
      /\.site-header nav a,\s*\n\.site-footer a\s*\{[^}]*background-color:\s*var\(--paper\)/s,
      "type over the strip carries its own paper backing, so it stays legible",
    );
    for (const [index, name] of NOTCH_TOKENS.entries()) {
      assert.match(
        siteCss,
        new RegExp(
          `\\.palette-strip > :nth-child\\(${index + 1}\\)\\s*\\{\\s*background:\\s*var\\(--${name}\\)`,
        ),
        `square ${index + 1} is --${name}`,
      );
    }
    assert.doesNotMatch(
      siteCss,
      new RegExp(
        `\\.palette-strip > :nth-child\\(\\d+\\)\\s*\\{\\s*background:\\s*var\\(--paper\\)`,
      ),
      "paper is the sheet, not a strip square",
    );
  });

  test("the strip's turn stays inside its reserved box and stays flat", () => {
    assert.match(
      siteCss,
      /\.palette-strip\.is-wheeling > span:not\(\.wheel-viewport\)\s*\{\s*visibility:\s*hidden/s,
      "the static squares hide during the turn, but not the viewport",
    );
    assert.match(
      siteCss,
      new RegExp(
        `\\.wheel-viewport\\s*\\{[^}]*position:\\s*absolute[^}]*inset:\\s*0[^}]*perspective:\\s*${PERSPECTIVE}px[^}]*pointer-events:\\s*none`,
        "s",
      ),
      "the viewport fills the strip, carries the wheel's perspective and ignores the pointer",
    );
    assert.match(
      siteCss,
      /\.wheel-stage\s*\{[^}]*top:\s*50%[^}]*left:\s*50%[^}]*width:\s*0[^}]*height:\s*0[^}]*transform-style:\s*preserve-3d/s,
      "the stage is a zero-size 3D centre point",
    );
    assert.match(
      siteCss,
      /\.wheel-notch\s*\{[^}]*background:\s*var\(--notch-color\)[^}]*backface-visibility:\s*hidden[^}]*will-change:\s*transform,\s*opacity/s,
      "each notch takes a palette colour, hides its back face, and promotes transform and opacity",
    );
    assert.doesNotMatch(
      siteCss,
      /\.wheel-notch::before/,
      "the hairline bleed is composited with scaleX, not a pseudo-element",
    );
    assert.doesNotMatch(
      siteCss,
      /--bleed/,
      "the wheel no longer drives layout through --bleed",
    );

    const forbidden = [
      "border",
      "border-radius",
      "box-shadow",
      "background-image",
      "filter",
      "backdrop-filter",
      "opacity",
      "overflow",
      "clip-path",
      "mask",
    ];
    for (const selector of [
      ".wheel-viewport",
      ".wheel-stage",
      ".wheel-notch",
    ]) {
      const start = siteCss.indexOf(`${selector} {`);
      assert.ok(start >= 0, `${selector} is styled`);
      const body = siteCss.slice(start, siteCss.indexOf("}", start));
      assert.doesNotMatch(body, /linear-gradient|radial-gradient/, selector);
      for (const property of forbidden) {
        assert.doesNotMatch(
          body,
          new RegExp(`(?:^|[;{])\\s*${property}\\s*:`),
          `${selector} adds no ${property}`,
        );
      }
    }
  });

  test("the build emits no prototype tree", () => {
    assert.equal(
      existsSync(join(output, "prototypes")),
      false,
      "no prototype tree",
    );
    for (const file of walk(output)) {
      assert.doesNotMatch(
        relative(output, file),
        /prototype/,
        `${file} is not a prototype`,
      );
    }
  });

  test("both palettes are installed and body text and links clear 4.5:1", () => {
    const block = (selector) => {
      const start = siteCss.indexOf(selector);
      assert.ok(start >= 0, `missing ${selector}`);
      const open = siteCss.indexOf("{", start);
      const close = siteCss.indexOf("}", open);
      return siteCss.slice(open + 1, close);
    };
    const token = (source, name) => {
      const match = source.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`));
      assert.ok(match, `missing --${name}`);
      return match[1];
    };

    const themes = [
      {
        selector: ":root {",
        paper: "#f4f4ed",
        ink: "#14140f",
        accent: "#b83d05",
        "accent-bright": "#ff9767",
        "sky-1": "#dfe5e7",
        "sky-2": "#c5d5e5",
        "sky-3": "#9ec8e4",
        "sky-4": "#2157cc",
      },
      {
        selector: ':root[data-theme="dark"] {',
        paper: "#4a484b",
        ink: "#ddd0c5",
        accent: "#ffab77",
        "accent-bright": "#f8cd70",
        "sky-1": "#c0bbac",
        "sky-2": "#777578",
        "sky-3": "#414042",
        "sky-4": "#1b1a16",
      },
    ];

    for (const theme of themes) {
      const source = block(theme.selector);
      for (const name of TOKENS) {
        assert.equal(
          token(source, name).toLowerCase(),
          theme[name],
          `${theme.selector} --${name}`,
        );
      }
      assert.ok(contrast(token(source, "ink"), token(source, "paper")) >= 4.5);
      assert.ok(
        contrast(token(source, "accent"), token(source, "paper")) >= 4.5,
      );
    }

    for (const name of TOKENS) {
      const uses = siteCss.match(new RegExp(`var\\(--${name}\\)`, "g")) ?? [];
      assert.ok(
        uses.length > 0,
        `--${name} must appear outside its declaration`,
      );
    }
  });

  test("the self-hosted font is emitted", () => {
    const font = join(output, "assets", "fonts", "CommitMonoV143-VF.woff2");

    assert.equal(statSync(font).isFile(), true);
  });

  test("the page palette crosses in step with the sky", () => {
    // The tokens are registered so they can be interpolated at all.
    for (const token of [
      "paper",
      "ink",
      "accent",
      "accent-bright",
      "sky-1",
      "sky-2",
      "sky-3",
      "sky-4",
    ]) {
      assert.match(
        siteCss,
        new RegExp(`@property --${token} \\{[^}]*syntax: "<color>"`, "s"),
        `--${token} is a registered colour`,
      );
    }

    // Same duration as the sky, and the cubic bezier of smoothstep carried
    // to five decimal places: P1 = (1/3, 0), P2 = (2/3, 1).
    const crossing = `cubic-bezier\\(0\\.33333, 0, 0\\.66667, 1\\)`;
    assert.match(
      siteCss,
      new RegExp(
        `:root\\.theme-fades \\{[^}]*--paper ${TRANSITION_MS}ms ${crossing}`,
        "s",
      ),
      "the tokens use the sky's time and easing",
    );
    assert.match(
      siteCss,
      new RegExp(
        `\\.sky::after \\{[^}]*transition: opacity ${TRANSITION_MS}ms ${crossing}`,
        "s",
      ),
      "the fallback crossfade uses the same time and easing",
    );

    // Without @property an unregistered token would cut over half-way through,
    // so the token transition is opt-in from the boot script.
    const boot = siteCss.slice(0, siteCss.indexOf(":root {"));
    assert.doesNotMatch(boot, /transition:/);
    assert.match(
      readFileSync(join(root, "layouts", "shell.sh"), "utf8"),
      /CSS\.registerProperty[^}]*theme-fades/s,
      "the boot script only fades where a custom property can be interpolated",
    );

    // The colour crossing is a blend, not motion, so it stays under reduced
    // motion while the wheel turn and sky drift stop.
    assert.match(
      siteCss,
      /(?:^|\n):root\.theme-fades\s*\{/,
      "the token fade is a top-level rule, not gated behind a media query",
    );
    assert.match(
      siteCss,
      /(?:^|\n):root\.theme-fades \.sky::after\s*\{/,
      "the fallback crossfade is a top-level rule, not gated behind a media query",
    );
  });

  test("each registered token starts at the colour its theme declares", () => {
    // The initial value is a second copy of the light palette beside :root: it
    // is what a browser uses before (or without) the :root declarations, so a
    // palette edit that misses it would show a stale colour.
    const lightBlock = siteCss.slice(
      siteCss.indexOf(":root {") + 1,
      siteCss.indexOf("}", siteCss.indexOf(":root {")),
    );

    for (const token of [
      "paper",
      "ink",
      "accent",
      "accent-bright",
      "sky-1",
      "sky-2",
      "sky-3",
      "sky-4",
    ]) {
      const declared = lightBlock.match(
        new RegExp(`--${token}:\\s*(#[0-9a-fA-F]{6})`),
      )?.[1];
      const initial = siteCss.match(
        new RegExp(
          `@property --${token} \\{[^}]*initial-value:\\s*(#[0-9a-fA-F]{6})`,
          "s",
        ),
      )?.[1];

      assert.ok(declared, `--${token} is declared on :root`);
      assert.equal(
        initial?.toLowerCase(),
        declared.toLowerCase(),
        `--${token}'s registered initial value matches the light palette`,
      );
    }
  });
});

test("committed project covers stay within the 1344px width cap and byte budgets", () => {
  const MAX_COVER_WIDTH = 1344;
  const MAX_COVER_BYTES = 160 * 1024;
  const MAX_TOTAL_COVER_BYTES = 1_500_000;

  const covers = walk(join(root, "assets", "projects"))
    .filter((file) => /\/cover\.[^/]+$/.test(file))
    .sort();
  assert.ok(covers.length > 0, "committed project covers exist");

  let totalBytes = 0;
  for (const file of covers) {
    const rel = relative(root, file);
    const bytes = statSync(file).size;
    totalBytes += bytes;

    const dims = spawnSync(
      "bash",
      [
        "-c",
        'set -euo pipefail; source "$1"; image_dimensions "$2"',
        "_",
        join(root, "scripts", "image.sh"),
        file,
      ],
      { encoding: "utf8" },
    );
    assert.equal(dims.status, 0, `${rel} dimensions are readable`);
    const [width, height] = dims.stdout.trim().split(/\s+/).map(Number);
    assert.ok(
      Number.isInteger(width) &&
        width > 0 &&
        Number.isInteger(height) &&
        height > 0,
      `${rel} has positive integer dimensions`,
    );
    assert.ok(
      width <= MAX_COVER_WIDTH,
      `${rel} width (${width}px) exceeds ${MAX_COVER_WIDTH}px cap`,
    );
    assert.ok(
      bytes <= MAX_COVER_BYTES,
      `${rel} size (${bytes} bytes) exceeds ${MAX_COVER_BYTES}-byte per-cover budget`,
    );
  }

  assert.ok(
    totalBytes <= MAX_TOTAL_COVER_BYTES,
    `total cover bytes (${totalBytes}) exceeds ${MAX_TOTAL_COVER_BYTES}-byte budget`,
  );
});
