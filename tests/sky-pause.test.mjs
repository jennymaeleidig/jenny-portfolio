// The sky motion toggle: markup, CSS, persistence, navigation sync and reduced motion
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { TRANSITION_MS } from "../assets/sky-core.mjs";
import { root, sharedSite } from "./support/site.mjs";

const { htmlFiles, siteCss } = await sharedSite();

test("every page renders the hidden sky motion toggle in header and footer", () => {
  const toggle =
    /<button class="sky-toggle" type="button" aria-pressed="false" aria-label="Pause sky animation" title="Pause sky animation" hidden><span class="sky-toggle-icon" aria-hidden="true"><\/span><\/button>/;

  for (const file of htmlFiles) {
    const html = readFileSync(file, "utf8");
    const header =
      html.match(/<header class="site-header">[\s\S]*?<\/header>/)?.[0] ?? "";
    const footer =
      html.match(/<footer class="site-footer">[\s\S]*?<\/footer>/)?.[0] ?? "";
    assert.match(
      header,
      toggle,
      `${relative(root, file)} header renders the sky toggle`,
    );
    assert.match(
      footer,
      toggle,
      `${relative(root, file)} footer renders the sky toggle`,
    );
  }

  assert.match(
    siteCss,
    /\.sky-toggle\[hidden\]\s*\{\s*display:\s*none;\s*\}/,
    "the hidden attribute hides the toggle even with flex layout",
  );
  assert.match(
    siteCss,
    /\.sky-toggle\s*\{[^}]*min-width:\s*24px[^}]*min-height:\s*24px/s,
    "the toggle meets the 24px minimum target size",
  );
  assert.match(
    readFileSync(join(root, "assets", "nav-controller.mjs"), "utf8"),
    /document\.dispatchEvent\(new Event\("sky-sync"\)\)/,
    "client-side navigation re-syncs the header sky toggle",
  );
});

let importCounter = 0;

/**
 * Run assets/sky.js against a minimal browser harness so pause persistence,
 * aria-pressed sync, themechange settling, reduced motion, and fallback mode
 * are exercised directly.
 */
async function mountSky({
  storedPaused = null,
  storageThrows = false,
  reducedMotion = false,
  hasContext = true,
  dark = false,
} = {}) {
  class FakeElement {
    constructor(classes = []) {
      this.classes = new Set(classes);
      this.attributes = new Map();
      this.hidden = false;
      this.style = {};
      this.listeners = new Map();
    }
    get classList() {
      const classes = this.classes;
      return {
        add: (name) => classes.add(name),
        remove: (name) => classes.delete(name),
        contains: (name) => classes.has(name),
      };
    }
    setAttribute(name, value) {
      this.attributes.set(name, String(value));
    }
    getAttribute(name) {
      return this.attributes.get(name) ?? null;
    }
    hasAttribute(name) {
      return this.attributes.has(name);
    }
    closest(selector) {
      if (selector.startsWith(".") && this.classes.has(selector.slice(1))) {
        return this;
      }
      return null;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
  }

  const skyEl = new FakeElement(["sky"]);
  const canvasEl = new FakeElement(["sky-canvas"]);
  canvasEl.width = 0;
  canvasEl.height = 0;
  canvasEl.getBoundingClientRect = () => ({
    width: 120,
    height: 80,
    top: 0,
    left: 0,
    bottom: 80,
    right: 120,
  });

  const draws = [];
  canvasEl.getContext = (type) => {
    if (!hasContext || type !== "2d") return null;
    return {
      createImageData: (w, h) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4),
      }),
      putImageData: (image) => {
        draws.push(new Uint8ClampedArray(image.data));
      },
    };
  };

  function makeToggle() {
    const btn = new FakeElement(["sky-toggle"]);
    btn.hidden = true;
    btn.setAttribute("aria-pressed", "false");
    return btn;
  }

  let headerToggle = makeToggle();
  const footerToggle = makeToggle();

  const docListeners = new Map();
  const doc = {
    hidden: false,
    documentElement: {
      dataset: dark ? { theme: "dark" } : {},
    },
    body: new FakeElement(),
    querySelector: (selector) => {
      if (selector === ".sky") return skyEl;
      if (selector === ".sky-canvas") return canvasEl;
      return null;
    },
    querySelectorAll: (selector) => {
      if (selector === ".sky-toggle") return [headerToggle, footerToggle];
      return [];
    },
    addEventListener: (type, fn) => {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    dispatchEvent: (event) => {
      for (const fn of docListeners.get(event.type) ?? []) {
        fn(event);
      }
      return true;
    },
  };

  const mediaListeners = [];
  const mediaQuery = {
    matches: reducedMotion,
    addEventListener: (type, fn) => {
      if (type === "change") mediaListeners.push(fn);
    },
  };

  const store = new Map();
  if (storedPaused !== null) store.set("sky-paused", storedPaused);

  const storage = {
    getItem: (key) => {
      if (storageThrows) throw new Error("storage blocked");
      return store.has(key) ? store.get(key) : null;
    },
    setItem: (key, value) => {
      if (storageThrows) throw new Error("storage blocked");
      store.set(key, String(value));
    },
  };

  let nextFrameId = 1;
  const scheduled = new Map();
  let cancelledCount = 0;
  let now = 1000;

  const raf = (fn) => {
    const id = nextFrameId++;
    scheduled.set(id, fn);
    return id;
  };
  const caf = (id) => {
    if (scheduled.delete(id)) cancelledCount += 1;
  };

  const win = {
    innerWidth: 64,
    innerHeight: 40,
    devicePixelRatio: 1,
    matchMedia: () => mediaQuery,
    addEventListener: () => {},
    setTimeout: globalThis.setTimeout,
  };

  const overrides = {
    window: win,
    document: doc,
    Element: FakeElement,
    localStorage: storage,
    requestAnimationFrame: raf,
    cancelAnimationFrame: caf,
    performance: { now: () => now },
  };
  const saved = Object.fromEntries(
    Object.keys(overrides).map((key) => [
      key,
      Object.getOwnPropertyDescriptor(globalThis, key),
    ]),
  );
  for (const [key, value] of Object.entries(overrides)) {
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
      enumerable: true,
    });
  }

  try {
    importCounter += 1;
    await import(`../assets/sky.js?case=${importCounter}`);
  } finally {
    // Keep globals attached for the caller's assertions; caller invokes cleanup().
  }

  return {
    skyEl,
    canvasEl,
    get headerToggle() {
      return headerToggle;
    },
    footerToggle,
    draws,
    store,
    scheduled,
    get cancelledCount() {
      return cancelledCount;
    },
    advanceNow(ms) {
      now += ms;
    },
    flushFrames(stepMs = 100) {
      const pending = [...scheduled.entries()];
      scheduled.clear();
      now += stepMs;
      for (const [, fn] of pending) fn(now);
    },
    clickToggle(target = headerToggle) {
      doc.dispatchEvent({
        type: "click",
        target,
        preventDefault() {},
      });
    },
    replaceHeaderAndSync() {
      headerToggle = makeToggle();
      doc.dispatchEvent({ type: "sky-sync" });
    },
    setTheme(nextDark) {
      if (nextDark) doc.documentElement.dataset.theme = "dark";
      else delete doc.documentElement.dataset.theme;
      doc.dispatchEvent({ type: "themechange" });
    },
    setReducedMotion(matches) {
      mediaQuery.matches = matches;
      for (const fn of mediaListeners) fn();
    },
    cleanup() {
      for (const [key, descriptor] of Object.entries(saved)) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else delete globalThis[key];
      }
    },
  };
}

test("clicking the toggle pauses and resumes rAF, persists state, and syncs both buttons", async () => {
  const env = await mountSky();
  try {
    assert.equal(env.headerToggle.hidden, false);
    assert.equal(env.footerToggle.hidden, false);
    assert.equal(env.headerToggle.getAttribute("aria-pressed"), "false");
    assert.equal(env.footerToggle.getAttribute("aria-pressed"), "false");
    assert.equal(env.scheduled.size, 1, "animation loop starts on load");

    // Advance one tick so the sky has moved, then pause.
    env.flushFrames(100);
    env.flushFrames(100);
    const drawsBeforePause = env.draws.length;

    env.clickToggle(env.headerToggle);
    assert.equal(env.scheduled.size, 0, "pausing cancels rAF");
    assert.ok(env.cancelledCount >= 1);
    assert.equal(env.store.get("sky-paused"), "true");
    assert.equal(env.headerToggle.getAttribute("aria-pressed"), "true");
    assert.equal(env.footerToggle.getAttribute("aria-pressed"), "true");
    assert.equal(
      env.draws.length,
      drawsBeforePause,
      "canvas stays frozen on current frame",
    );

    // Resume via the footer toggle.
    env.clickToggle(env.footerToggle);
    assert.equal(env.scheduled.size, 1, "resuming restarts rAF");
    assert.equal(env.store.get("sky-paused"), "false");
    assert.equal(env.headerToggle.getAttribute("aria-pressed"), "false");
    assert.equal(env.footerToggle.getAttribute("aria-pressed"), "false");
  } finally {
    env.cleanup();
  }
});

test("stored pause preference prevents any initial animation frame on reload", async () => {
  const env = await mountSky({ storedPaused: "true" });
  try {
    assert.equal(
      env.scheduled.size,
      0,
      "no requestAnimationFrame is scheduled when pre-paused",
    );
    assert.equal(env.headerToggle.hidden, false);
    assert.equal(env.headerToggle.getAttribute("aria-pressed"), "true");
    assert.equal(env.footerToggle.getAttribute("aria-pressed"), "true");
    assert.ok(env.draws.length >= 1, "a static initial frame is painted");
  } finally {
    env.cleanup();
  }
});

test("blocked localStorage degrades gracefully to session-only pausing", async () => {
  const env = await mountSky({ storageThrows: true });
  try {
    assert.equal(env.scheduled.size, 1);
    env.clickToggle(env.headerToggle);
    assert.equal(env.scheduled.size, 0);
    assert.equal(env.headerToggle.getAttribute("aria-pressed"), "true");
    assert.equal(env.footerToggle.getAttribute("aria-pressed"), "true");
  } finally {
    env.cleanup();
  }
});

test("sky-sync restores hidden and aria-pressed on a replaced header toggle", async () => {
  const env = await mountSky();
  try {
    env.clickToggle(env.headerToggle);
    assert.equal(env.headerToggle.getAttribute("aria-pressed"), "true");

    env.replaceHeaderAndSync();
    assert.equal(env.headerToggle.hidden, false);
    assert.equal(env.headerToggle.getAttribute("aria-pressed"), "true");
    assert.equal(env.scheduled.size, 0, "sky remains paused across nav");
  } finally {
    env.cleanup();
  }
});

test("themechange while paused crossfades the sky without restarting drift", async () => {
  const env = await mountSky({ storedPaused: "true", dark: false });
  try {
    const drawsBefore = env.draws.length;
    env.setTheme(true);
    assert.equal(env.scheduled.size, 1, "themechange schedules the crossing");
    env.flushFrames(0);
    env.flushFrames(0);
    env.flushFrames(Math.floor(TRANSITION_MS / 2));
    assert.ok(
      env.draws.length > drawsBefore,
      "paused crossing paints an intermediate frame",
    );
    assert.ok(
      env.scheduled.size >= 1,
      "paused crossing keeps its frame loop while in flight",
    );
    const mid = env.draws[env.draws.length - 1];
    env.flushFrames(TRANSITION_MS);
    assert.equal(
      env.scheduled.size,
      0,
      "paused crossing stops scheduling once settled",
    );
    const settled = env.draws[env.draws.length - 1];
    assert.notDeepEqual(
      [...mid],
      [...settled],
      "crossing continues to the dark palette instead of jumping",
    );
    const drawsAfter = env.draws.length;
    env.flushFrames(100);
    assert.equal(
      env.draws.length,
      drawsAfter,
      "paused sky paints no drift frames after the crossing",
    );
  } finally {
    env.cleanup();
  }
});

test("enabling prefers-reduced-motion stops drift while an in-flight crossing finishes", async () => {
  const env = await mountSky({ reducedMotion: false, dark: false });
  try {
    // Trigger a theme crossing so flight is active.
    env.setTheme(true);
    env.flushFrames(0);
    assert.ok(env.scheduled.size >= 1);

    const drawsBefore = env.draws.length;
    env.setReducedMotion(true);
    assert.equal(
      env.scheduled.size,
      1,
      "the in-flight crossing keeps a frame loop",
    );
    assert.equal(env.headerToggle.getAttribute("aria-pressed"), "true");
    assert.equal(env.footerToggle.getAttribute("aria-pressed"), "true");
    env.flushFrames(0);
    env.flushFrames(TRANSITION_MS);
    assert.ok(
      env.draws.length > drawsBefore,
      "the crossing paints its settled frame",
    );
    assert.equal(
      env.scheduled.size,
      0,
      "reduced motion stops the loop once the crossing settles",
    );
    const drawsAfter = env.draws.length;
    env.flushFrames(100);
    assert.equal(env.draws.length, drawsAfter, "no drift animation remains");
  } finally {
    env.cleanup();
  }
});

test("fallback mode without a drawing context keeps the motion toggle hidden", async () => {
  const env = await mountSky({ hasContext: false });
  try {
    assert.equal(env.skyEl.classList.contains("sky--fallback"), true);
    assert.equal(env.headerToggle.hidden, true);
    assert.equal(env.footerToggle.hidden, true);

    env.replaceHeaderAndSync();
    assert.equal(env.headerToggle.hidden, true);
  } finally {
    env.cleanup();
  }
});
