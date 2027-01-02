// The palette strip: stored choice, boot script and the DOM half of the switch
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  DARK,
  LIGHT,
  THEME_STORAGE_KEY,
  declaredTokens,
  isDark,
} from "../assets/theme-core.mjs";
import {
  NOTCH_TOKENS,
  createThemeController,
} from "../assets/theme-controller.mjs";
import { NOTCH_COUNT, TURN_MS } from "../assets/wheel-core.mjs";
import { FakeElement, FakeEvent, createBrowserEnv } from "./support/dom.mjs";
import { root, sharedSite } from "./support/site.mjs";

const shell = readFileSync(join(root, "layouts", "shell.sh"), "utf8");

const LIGHT_PALETTE = [
  "#14140f",
  "#2f6f8f",
  "#4c9ac2",
  "#dfe5e7",
  "#c6d4da",
  "#9fb7c4",
  "#6e92a8",
];
const DARK_PALETTE = [
  "#ddd0c5",
  "#d99b66",
  "#f0be88",
  "#c0bbac",
  "#6b7380",
  "#384354",
  "#182130",
];

function styleRule(selectorText, map) {
  return {
    selectorText,
    style: { getPropertyValue: (name) => map[name] ?? "" },
    cssRules: { length: 0 },
  };
}

function paletteSheet(light = LIGHT_PALETTE, dark = DARK_PALETTE) {
  const lightMap = Object.fromEntries(
    NOTCH_TOKENS.map((token, index) => [token, light[index] ?? ""]),
  );
  const darkMap = Object.fromEntries(
    NOTCH_TOKENS.map((token, index) => [token, dark[index] ?? ""]),
  );
  return {
    cssRules: [
      styleRule(":root", lightMap),
      styleRule(`:root[data-theme="${DARK}"]`, darkMap),
    ],
  };
}

function makeStrip(role = "header") {
  const container = new FakeElement(role === "footer" ? "footer" : "header", {
    className: role === "footer" ? "site-footer" : "site-header",
  });
  const button = new FakeElement("button", {
    className: "palette-strip",
    attributes: { "aria-label": "Theme" },
  });
  for (let index = 0; index < NOTCH_COUNT; index += 1) {
    button.append(
      new FakeElement("span", {
        rect: {
          x: index * 10,
          y: 0,
          top: 0,
          left: index * 10,
          right: index * 10 + 10,
          bottom: 10,
          width: 10,
          height: 10,
        },
      }),
    );
  }
  container.append(button);
  return { container, button };
}

function setupTheme({
  dark = false,
  reducedMotion = false,
  styleSheets = [paletteSheet()],
  roles = ["header", "footer"],
  mediaMatches = {},
} = {}) {
  const env = createBrowserEnv({ reducedMotion, mediaMatches });
  if (dark) env.document.documentElement.dataset.theme = DARK;
  env.document.styleSheets = styleSheets;

  const strips = roles.map((role) => {
    const built = makeStrip(role);
    env.document.body.append(built.container);
    return built;
  });

  const controller = createThemeController({
    document: env.document,
    window: env.window,
    localStorage: env.localStorage,
    performance: env.window.performance,
    requestAnimationFrame: env.window.requestAnimationFrame,
    Event: env.Event,
    Element: env.Element,
  });

  return { env, strips, controller };
}

test("the theme module names its storage key and tokens", () => {
  assert.equal(THEME_STORAGE_KEY, "theme");
  assert.equal(DARK, "dark");
  assert.equal(LIGHT, "light");
  assert.equal(isDark(DARK), true);
  assert.equal(isDark(LIGHT), false);
  assert.equal(isDark(undefined), false);
  assert.equal(isDark(null), false);
  assert.equal(isDark(""), false);
});

test("the shell boot script carries the same key and dark token", () => {
  assert.match(
    shell,
    new RegExp(`^theme_storage_key=${THEME_STORAGE_KEY}$`, "m"),
    "the shell names the same storage key",
  );
  assert.match(
    shell,
    new RegExp(`^theme_dark=${DARK}$`, "m"),
    "the shell names the same dark token",
  );
  assert.match(
    shell,
    /localStorage\.getItem\("\$theme_storage_key"\) === "\$theme_dark"/,
    "the boot script reads the stored dark choice",
  );
  assert.match(
    shell,
    /document\.documentElement\.dataset\.theme = "\$theme_dark"/,
    "the boot script applies the dark token before paint",
  );
});

test("the strip syncs every control from the active theme", () => {
  const { env, strips } = setupTheme();

  for (const { button } of strips) {
    assert.equal(button.getAttribute("aria-pressed"), "false");
    assert.equal(
      button.getAttribute("aria-label"),
      "Theme",
      "the name stays fixed; the pressed state carries the choice",
    );
    assert.equal(button.getAttribute("title"), null);
  }

  env.document.documentElement.dataset.theme = DARK;
  env.document.dispatchEvent(new FakeEvent("theme-sync"));

  for (const { button } of strips) {
    assert.equal(button.getAttribute("aria-pressed"), "true");
    assert.equal(button.getAttribute("aria-label"), "Theme");
  }
});

test("clicking a strip stores the choice and repaints the theme", () => {
  const { env, strips } = setupTheme({ reducedMotion: true });
  let changes = 0;
  env.document.addEventListener("themechange", () => {
    changes += 1;
  });

  const clickToDark = new FakeEvent("click", {
    target: strips[0].button.childNodes[0],
  });
  env.document.dispatchEvent(clickToDark);

  assert.equal(clickToDark.defaultPrevented, true);
  assert.equal(env.document.documentElement.dataset.theme, DARK);
  assert.equal(env.localStorage.getItem(THEME_STORAGE_KEY), DARK);
  assert.equal(changes, 1);
  for (const { button } of strips) {
    assert.equal(button.getAttribute("aria-pressed"), "true");
  }

  const clickToLight = new FakeEvent("click", { target: strips[1].button });
  env.document.dispatchEvent(clickToLight);

  assert.equal(clickToLight.defaultPrevented, true);
  assert.equal(env.document.documentElement.dataset.theme, undefined);
  assert.equal(env.localStorage.getItem(THEME_STORAGE_KEY), LIGHT);
  assert.equal(changes, 2);
  for (const { button } of strips) {
    assert.equal(button.getAttribute("aria-pressed"), "false");
  }
});

test("the theme changes first and the wheel paints the receipt", () => {
  const env = createBrowserEnv();
  const events = [];

  const sheet = paletteSheet();
  let paletteReads = 0;
  env.document.styleSheets = [
    {
      get cssRules() {
        paletteReads += 1;
        events.push(`palette-${paletteReads}`);
        return sheet.cssRules;
      },
    },
  ];

  const header = makeStrip("header");
  const footer = makeStrip("footer");
  env.document.body.append(header.container, footer.container);

  const origCreateElement = env.document.createElement.bind(env.document);
  let wheelCreated = false;
  env.document.createElement = (tag) => {
    if (!wheelCreated) {
      wheelCreated = true;
      events.push("wheel-create");
    }
    return origCreateElement(tag);
  };

  env.document.addEventListener("themechange", () => {
    events.push("themechange");
    assert.equal(env.document.documentElement.dataset.theme, DARK);
    assert.equal(header.button.querySelector(".wheel-viewport"), null);
  });

  const origRaf = env.window.requestAnimationFrame.bind(env.window);
  env.window.requestAnimationFrame = (cb) => {
    events.push("raf");
    return origRaf(cb);
  };

  createThemeController({
    document: env.document,
    window: env.window,
    localStorage: env.localStorage,
    performance: env.window.performance,
    requestAnimationFrame: env.window.requestAnimationFrame,
    Event: env.Event,
    Element: env.Element,
  });

  env.document.dispatchEvent(new FakeEvent("click", { target: header.button }));

  assert.deepEqual(events, [
    "palette-1",
    "palette-2",
    "themechange",
    "wheel-create",
    "raf",
  ]);

  const headerNotches = header.button.querySelectorAll(".wheel-notch");
  const footerNotches = footer.button.querySelectorAll(".wheel-notch");
  assert.equal(headerNotches.length, NOTCH_COUNT * 2);
  assert.equal(footerNotches.length, NOTCH_COUNT * 2);
  assert.deepEqual(
    headerNotches
      .slice(0, NOTCH_COUNT)
      .map((n) => n.style.getPropertyValue("--notch-color")),
    LIGHT_PALETTE,
    "header outgoing notches carry the declared light palette",
  );
  assert.deepEqual(
    headerNotches
      .slice(NOTCH_COUNT)
      .map((n) => n.style.getPropertyValue("--notch-color")),
    DARK_PALETTE,
    "header incoming notches carry the declared dark palette",
  );
  assert.deepEqual(
    footerNotches
      .slice(0, NOTCH_COUNT)
      .map((n) => n.style.getPropertyValue("--notch-color")),
    [...LIGHT_PALETTE].reverse(),
    "footer notches reverse strip order",
  );
  assert.notEqual(
    headerNotches[0].style.transform,
    "",
    "frameAt(0) is painted before the first animation frame",
  );
});

test("a turn in flight ignores further clicks", () => {
  const { env, strips } = setupTheme();

  env.document.dispatchEvent(
    new FakeEvent("click", { target: strips[0].button }),
  );
  assert.equal(env.document.documentElement.dataset.theme, DARK);
  assert.equal(strips[0].button.querySelectorAll(".wheel-viewport").length, 1);

  env.document.dispatchEvent(
    new FakeEvent("click", { target: strips[0].button }),
  );
  assert.equal(env.document.documentElement.dataset.theme, DARK);
  assert.equal(strips[0].button.querySelectorAll(".wheel-viewport").length, 1);
});

test("reduced motion swaps the theme with no wheel", () => {
  const { env, strips } = setupTheme({ reducedMotion: true });

  env.document.dispatchEvent(
    new FakeEvent("click", { target: strips[0].button }),
  );

  assert.equal(env.document.documentElement.dataset.theme, DARK);
  assert.equal(env.pendingAnimationFrames(), 0);
  for (const { button } of strips) {
    assert.equal(button.classList.contains("is-wheeling"), false);
    assert.equal(button.querySelector(".wheel-viewport"), null);
    assert.equal(button.getAttribute("aria-busy"), null);
  }
});

test("enabling reduced motion mid-turn finishes it without a lock frame", () => {
  const { env, strips } = setupTheme();

  env.document.dispatchEvent(
    new FakeEvent("click", { target: strips[0].button }),
  );
  assert.equal(strips[0].button.classList.contains("is-wheeling"), true);

  env.motionQuery().setMatches(true);

  for (const { button } of strips) {
    assert.equal(button.classList.contains("is-wheeling"), false);
    assert.equal(button.querySelector(".wheel-viewport"), null);
    assert.equal(button.getAttribute("aria-busy"), null);
  }
  // Flushing the already-queued warm-up frame is a no-op and schedules nothing.
  env.flushAnimationFrame(16);
  assert.equal(env.pendingAnimationFrames(), 0);
});

test("navigation finishes an in-flight turn and re-syncs the new strips", () => {
  const { env, strips } = setupTheme();

  env.document.dispatchEvent(
    new FakeEvent("click", { target: strips[0].button }),
  );
  assert.equal(strips[0].button.classList.contains("is-wheeling"), true);

  // Simulate nav.js replacing the header with a fresh strip.
  const replacement = makeStrip("header");
  strips[0].container.replaceChildren(replacement.button);

  env.document.dispatchEvent(new FakeEvent("theme-sync"));

  assert.equal(strips[0].button.classList.contains("is-wheeling"), false);
  assert.equal(strips[1].button.classList.contains("is-wheeling"), false);
  assert.equal(strips[1].button.getAttribute("aria-busy"), null);
  assert.equal(replacement.button.getAttribute("aria-pressed"), "true");
  assert.equal(strips[1].button.getAttribute("aria-pressed"), "true");
});

test("the turn marks both strips busy and clears them together", () => {
  const { env, strips } = setupTheme();

  env.document.dispatchEvent(
    new FakeEvent("click", { target: strips[0].button }),
  );
  for (const { button } of strips) {
    assert.equal(button.getAttribute("aria-busy"), "true");
    assert.equal(button.classList.contains("is-wheeling"), true);
    assert.notEqual(button.querySelector(".wheel-viewport"), null);
  }

  // Warm-up frame stamps startTime = 100.
  env.flushAnimationFrame(100);
  // Mid-turn frame.
  env.flushAnimationFrame(100 + TURN_MS / 2);
  assert.equal(strips[0].button.getAttribute("aria-busy"), "true");

  // Resting frame at TURN_MS schedules finish.
  env.flushAnimationFrame(100 + TURN_MS);
  assert.equal(strips[0].button.getAttribute("aria-busy"), "true");

  // Finish frame cleans up both strips together.
  env.flushAnimationFrame(100 + TURN_MS + 16);
  for (const { button } of strips) {
    assert.equal(button.getAttribute("aria-busy"), null);
    assert.equal(button.classList.contains("is-wheeling"), false);
    assert.equal(button.querySelector(".wheel-viewport"), null);
  }
});

test("an ended turn cannot clear the next one", () => {
  const env = createBrowserEnv();
  const callbacks = [];
  env.window.requestAnimationFrame = (cb) => {
    callbacks.push(cb);
    return callbacks.length;
  };
  env.document.styleSheets = [paletteSheet()];
  const header = makeStrip("header");
  env.document.body.append(header.container);

  createThemeController({
    document: env.document,
    window: env.window,
    localStorage: env.localStorage,
    performance: env.window.performance,
    requestAnimationFrame: env.window.requestAnimationFrame,
    Event: env.Event,
    Element: env.Element,
  });

  // Start turn 1 and end it via theme-sync before its warm-up callback runs.
  env.document.dispatchEvent(new FakeEvent("click", { target: header.button }));
  assert.equal(callbacks.length, 1);
  const staleWarmup = callbacks.shift();
  env.document.dispatchEvent(new FakeEvent("theme-sync"));

  // Start turn 2.
  env.document.dispatchEvent(new FakeEvent("click", { target: header.button }));
  assert.equal(header.button.classList.contains("is-wheeling"), true);
  assert.equal(header.button.getAttribute("aria-busy"), "true");
  const turn2Viewport = header.button.querySelector(".wheel-viewport");

  // Running turn 1's stale callback must not touch turn 2.
  staleWarmup(16);
  assert.equal(header.button.classList.contains("is-wheeling"), true);
  assert.equal(header.button.getAttribute("aria-busy"), "true");
  assert.equal(header.button.querySelector(".wheel-viewport"), turn2Viewport);
});

test("the strips are resolved at the start of each turn", () => {
  const { env, strips } = setupTheme({ roles: ["header"] });
  const fresh = makeStrip("header");
  strips[0].container.replaceChildren(fresh.button);

  env.document.dispatchEvent(new FakeEvent("click", { target: fresh.button }));

  assert.equal(fresh.button.classList.contains("is-wheeling"), true);
  assert.equal(fresh.button.getAttribute("aria-busy"), "true");
  assert.notEqual(fresh.button.querySelector(".wheel-viewport"), null);
});

test("the wheel viewport is hidden from assistive technology", () => {
  const { env, strips } = setupTheme();

  env.document.dispatchEvent(
    new FakeEvent("click", { target: strips[0].button }),
  );
  const viewport = strips[0].button.querySelector(".wheel-viewport");
  assert.notEqual(viewport, null);
  assert.equal(viewport.getAttribute("aria-hidden"), "true");
  assert.equal(viewport.getAttribute("data-preset"), null);
  assert.equal(strips[0].button.getAttribute("data-preset"), null);
});

test("the wheel reads declared palettes, not the fading page", () => {
  assert.deepEqual(NOTCH_TOKENS, [
    "--ink",
    "--accent",
    "--accent-bright",
    "--sky-1",
    "--sky-2",
    "--sky-3",
    "--sky-4",
  ]);

  // Unreadable stylesheet (e.g. cross-origin SecurityError) switches without a wheel.
  const unreadable = setupTheme({
    styleSheets: [
      {
        get cssRules() {
          throw new Error("SecurityError");
        },
      },
    ],
  });
  unreadable.env.document.dispatchEvent(
    new FakeEvent("click", { target: unreadable.strips[0].button }),
  );
  assert.equal(unreadable.env.document.documentElement.dataset.theme, DARK);
  assert.equal(
    unreadable.strips[0].button.querySelector(".wheel-viewport"),
    null,
    "an unreadable sheet switches without the wheel",
  );

  // Incomplete stylesheet switches without a wheel.
  const incomplete = setupTheme({
    styleSheets: [
      {
        cssRules: [
          styleRule(":root", { "--ink": "#14140f" }),
          styleRule(`:root[data-theme="${DARK}"]`, { "--ink": "#ddd0c5" }),
        ],
      },
    ],
  });
  incomplete.env.document.dispatchEvent(
    new FakeEvent("click", { target: incomplete.strips[0].button }),
  );
  assert.equal(incomplete.env.document.documentElement.dataset.theme, DARK);
  assert.equal(
    incomplete.strips[0].button.querySelector(".wheel-viewport"),
    null,
    "a partial palette switches without the wheel",
  );

  // Print-only overrides are ignored on screen.
  const printOverride = {
    media: { mediaText: "print" },
    cssRules: [
      styleRule(`:root, :root[data-theme="${DARK}"]`, { "--ink": "#000000" }),
    ],
  };
  const withPrint = setupTheme({
    styleSheets: [{ cssRules: [...paletteSheet().cssRules, printOverride] }],
    mediaMatches: { print: false },
  });
  assert.deepEqual(withPrint.controller.declaredPalette(false), LIGHT_PALETTE);
  assert.deepEqual(withPrint.controller.declaredPalette(true), DARK_PALETTE);
});

test("an exception inside swap() resets animating, aria-busy, and partial wheel nodes so the next click works", () => {
  // 1. Exception during setTheme (via themechange listener)
  {
    const { env, strips } = setupTheme();
    let shouldThrow = true;
    env.document.addEventListener("themechange", () => {
      if (shouldThrow) {
        shouldThrow = false;
        throw new Error("themechange listener failed");
      }
    });

    assert.throws(
      () =>
        env.document.dispatchEvent(
          new FakeEvent("click", { target: strips[0].button }),
        ),
      /themechange listener failed/,
    );
    assert.equal(env.document.documentElement.dataset.theme, DARK);
    for (const { button } of strips) {
      assert.equal(button.getAttribute("aria-busy"), null);
      assert.equal(button.classList.contains("is-wheeling"), false);
      assert.equal(button.querySelector(".wheel-viewport"), null);
    }

    // Next click must toggle back to light.
    env.document.dispatchEvent(
      new FakeEvent("click", { target: strips[0].button }),
    );
    assert.equal(env.document.documentElement.dataset.theme, undefined);
  }

  // 2. Exception during makeWheel on the second strip after the first wheel was appended
  {
    const { env, strips } = setupTheme();
    const origAppend = strips[1].button.append.bind(strips[1].button);
    let failSecond = true;
    strips[1].button.append = (...nodes) => {
      if (failSecond) {
        failSecond = false;
        throw new Error("makeWheel failed");
      }
      return origAppend(...nodes);
    };

    assert.throws(
      () =>
        env.document.dispatchEvent(
          new FakeEvent("click", { target: strips[0].button }),
        ),
      /makeWheel failed/,
    );
    for (const { button } of strips) {
      assert.equal(button.getAttribute("aria-busy"), null);
      assert.equal(button.classList.contains("is-wheeling"), false);
      assert.equal(button.querySelector(".wheel-viewport"), null);
    }

    // Next click must not be locked out.
    env.document.dispatchEvent(
      new FakeEvent("click", { target: strips[0].button }),
    );
    assert.equal(env.document.documentElement.dataset.theme, undefined);
  }

  // 3. Exception during setBusy after wheels were built
  {
    const { env, strips } = setupTheme();
    const origSetAttr = strips[1].button.setAttribute.bind(strips[1].button);
    let failBusy = true;
    strips[1].button.setAttribute = (name, value) => {
      if (failBusy && name === "aria-busy") {
        failBusy = false;
        throw new Error("setBusy failed");
      }
      return origSetAttr(name, value);
    };

    assert.throws(
      () =>
        env.document.dispatchEvent(
          new FakeEvent("click", { target: strips[0].button }),
        ),
      /setBusy failed/,
    );
    for (const { button } of strips) {
      assert.equal(button.getAttribute("aria-busy"), null);
      assert.equal(button.classList.contains("is-wheeling"), false);
      assert.equal(button.querySelector(".wheel-viewport"), null);
    }

    env.document.dispatchEvent(
      new FakeEvent("click", { target: strips[0].button }),
    );
    assert.equal(env.document.documentElement.dataset.theme, undefined);
  }
});

test("a plain rule still yields its tokens, empty cssRules and all", () => {
  // Chrome gives every style rule a `cssRules` list of its own, empty unless
  // the rule nests. Walking only the rules that have one skipped every plain
  // rule, which silently left the wheel with the fading page's colours.
  const decls = (map) => ({
    getPropertyValue: (name) => map[name] ?? "",
  });
  const plain = (selector, map) => ({
    selectorText: selector,
    style: decls(map),
    cssRules: { length: 0 },
  });
  const nested = (children) => ({
    cssRules: { length: children.length, ...children },
  });

  const rules = [
    plain(":root", { "--ink": "#14140f", "--sky-1": "#dfe5e7" }),
    plain(':root[data-theme="dark"]', {
      "--ink": "#ddd0c5",
      "--sky-1": "#c0bbac",
    }),
    nested([plain(":root", { "--ink": "#000000" })]),
  ];
  const tokens = ["--ink", "--sky-1"];

  assert.deepEqual(
    [...declaredTokens(rules, ":root", tokens)],
    [
      ["--ink", "#000000"],
      ["--sky-1", "#dfe5e7"],
    ],
    "the last declaration wins, whether plain or nested",
  );
  assert.deepEqual(
    [...declaredTokens(rules, ':root[data-theme="dark"]', tokens)],
    [
      ["--ink", "#ddd0c5"],
      ["--sky-1", "#c0bbac"],
    ],
  );

  assert.deepEqual(
    [
      ...declaredTokens(
        [plain(":root", { "--ink": "#14140f" })],
        ":root",
        tokens,
      ),
    ],
    [["--ink", "#14140f"]],
    "a missing token is simply absent, which the caller reads as a fallback",
  );
});

test("a grouped selector and an inactive block are read correctly", () => {
  const style = (map) => ({ getPropertyValue: (name) => map[name] ?? "" });
  const plain = (selectorText, map) => ({ selectorText, style: style(map) });
  const group = (children, mediaText) => ({
    media: { mediaText },
    cssRules: { length: children.length, ...children },
  });

  const rules = [
    plain(":root", { "--ink": "#14140f" }),
    group(
      [
        // The print palette: a grouped selector, and never in force on screen.
        plain(':root, :root[data-theme="dark"]', { "--ink": "#000000" }),
      ],
      "print",
    ),
    group(
      [
        // A narrow viewport may legitimately override a token.
        plain(":root", { "--ink": "#222222" }),
      ],
      "(min-width: 40em)",
    ),
  ];

  assert.deepEqual(
    [...declaredTokens(rules, ":root", ["--ink"], () => false)],
    [["--ink", "#14140f"]],
    "an inactive block contributes nothing",
  );
  assert.deepEqual(
    [...declaredTokens(rules, ":root", ["--ink"], () => true)],
    [["--ink", "#222222"]],
    "an active block contributes, and the last declaration wins",
  );
  assert.deepEqual(
    [
      ...declaredTokens(
        rules,
        ':root[data-theme="dark"]',
        ["--ink"],
        () => false,
      ),
    ],
    [],
    "the dark selector is not in the screen rule list",
  );
});

test("strip geometry is measured before setTheme and makeWheel only writes", () => {
  const { env, strips } = setupTheme();
  const events = [];

  for (const [index, { button }] of strips.entries()) {
    for (const square of button.querySelectorAll(":scope > span")) {
      const origRect = square.getBoundingClientRect.bind(square);
      square.getBoundingClientRect = () => {
        events.push(`read-${index}`);
        return origRect();
      };
    }
    const origAppend = button.append.bind(button);
    button.append = (...nodes) => {
      events.push(`write-${index}`);
      return origAppend(...nodes);
    };
  }

  env.document.addEventListener("themechange", () => {
    events.push("themechange");
  });

  env.document.dispatchEvent(
    new FakeEvent("click", { target: strips[0].button }),
  );

  const themeChangeIndex = events.indexOf("themechange");
  assert.ok(themeChangeIndex > 0, "layout reads happen before themechange");
  const readsAfterThemeChange = events
    .slice(themeChangeIndex + 1)
    .filter((entry) => entry.startsWith("read-"));
  assert.deepEqual(
    readsAfterThemeChange,
    [],
    "makeWheel performs no layout reads after setTheme mutates data-theme",
  );
  assert.deepEqual(
    events.slice(themeChangeIndex + 1),
    ["write-0", "write-1"],
    "only DOM writes occur after setTheme",
  );
});

test("declaredPalette caches non-null results and skips caching null", () => {
  let reads = 0;
  let valid = false;
  const fullSheet = paletteSheet();
  const incompleteSheet = {
    cssRules: [
      styleRule(":root", { "--ink": "#14140f" }),
      styleRule(`:root[data-theme="${DARK}"]`, { "--ink": "#ddd0c5" }),
    ],
  };

  const { controller } = setupTheme({
    styleSheets: [
      {
        get cssRules() {
          reads += 1;
          return (valid ? fullSheet : incompleteSheet).cssRules;
        },
      },
    ],
  });

  assert.equal(controller.declaredPalette(false), null);
  assert.equal(controller.declaredPalette(false), null);
  assert.equal(
    reads,
    2,
    "null results are never cached, so subsequent calls re-read styleSheets",
  );

  valid = true;
  assert.deepEqual(controller.declaredPalette(false), LIGHT_PALETTE);
  assert.equal(reads, 3);
  assert.deepEqual(controller.declaredPalette(false), LIGHT_PALETTE);
  assert.equal(
    reads,
    3,
    "cached light palette returns without walking document.styleSheets",
  );

  assert.deepEqual(controller.declaredPalette(true), DARK_PALETTE);
  assert.equal(reads, 4);
  assert.deepEqual(controller.declaredPalette(true), DARK_PALETTE);
  assert.equal(
    reads,
    4,
    "cached dark palette returns without walking document.styleSheets",
  );
});

test("paintWheel composites the hairline bleed with scaleX and never writes --bleed", () => {
  const { env, strips } = setupTheme({ roles: ["header"] });
  env.document.dispatchEvent(
    new FakeEvent("click", { target: strips[0].button }),
  );
  // Warm-up frame stamps startTime = 100, then advance mid-turn so curvature > 0.
  env.flushAnimationFrame(100);
  env.flushAnimationFrame(100 + TURN_MS / 2);

  const notches = strips[0].button.querySelectorAll(".wheel-notch");
  assert.equal(notches.length, NOTCH_COUNT * 2);
  for (const notch of notches) {
    assert.equal(
      notch.style.getPropertyValue("--bleed"),
      "",
      "paintWheel does not write --bleed",
    );
    assert.match(
      notch.style.transform,
      /scaleX\(\d+\.\d{5}\)$/,
      "paintWheel appends scaleX to notch.el.style.transform",
    );
  }
  const midScale = Number(
    notches[0].style.transform.match(/scaleX\((\d+\.\d{5})\)$/)?.[1],
  );
  assert.ok(
    midScale > 1,
    "mid-turn curvature scales a non-zero strip width above 1",
  );

  // Zero-width strip guards against division by zero and uses scaleX(1.00000).
  const zero = setupTheme({ roles: ["header"] });
  for (const square of zero.strips[0].button.querySelectorAll(
    ":scope > span",
  )) {
    square.getBoundingClientRect = () => ({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      width: 0,
      height: 0,
    });
  }
  zero.env.document.dispatchEvent(
    new FakeEvent("click", { target: zero.strips[0].button }),
  );
  zero.env.flushAnimationFrame(100);
  zero.env.flushAnimationFrame(100 + TURN_MS / 2);
  const zeroNotches = zero.strips[0].button.querySelectorAll(".wheel-notch");
  for (const notch of zeroNotches) {
    assert.match(
      notch.style.transform,
      /scaleX\(1\.00000\)$/,
      "zero-width strip falls back to scaleX(1.00000)",
    );
  }
});

describe("built site", () => {
  let output;
  let siteCss;

  before(async () => {
    ({ output, siteCss } = await sharedSite());
  });

  test("the home page starts light and leaves the choice to the boot script", () => {
    const home = readFileSync(join(output, "index.html"), "utf8");

    assert.doesNotMatch(
      home,
      /<html[^>]*\bdata-theme=/,
      "the markup does not preselect a theme",
    );
    assert.match(home, /<meta name="color-scheme" content="light">/);
  });

  test("the theme does not follow the system preference", () => {
    for (const [name, source] of [
      ["site.css", siteCss],
      ["shell.sh", shell],
    ]) {
      assert.doesNotMatch(
        source,
        /prefers-color-scheme/,
        `${name} stays manual`,
      );
    }

    const { env, strips } = setupTheme();
    env.document.dispatchEvent(
      new FakeEvent("click", { target: strips[0].button }),
    );
    assert.equal(
      env.matchMediaCalls.some((query) =>
        query.includes("prefers-color-scheme"),
      ),
      false,
      "the theme controller never queries prefers-color-scheme",
    );
  });
});
