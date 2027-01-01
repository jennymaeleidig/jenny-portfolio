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
import { root, sharedSite } from "./support/site.mjs";

const theme = readFileSync(join(root, "assets", "theme.js"), "utf8");
const shell = readFileSync(join(root, "layouts", "shell.sh"), "utf8");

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
  assert.match(theme, /document\.querySelectorAll\("\.palette-strip"\)/);
  assert.match(
    theme,
    /control\.setAttribute\("aria-pressed", String\(dark\)\)/,
  );
  assert.doesNotMatch(
    theme,
    /setAttribute\("(aria-label|title)", label\)/,
    "the name stays fixed; the pressed state carries the choice",
  );
  assert.match(theme, /document\.addEventListener\("theme-sync"/);
});

test("clicking a strip stores the choice and repaints the theme", () => {
  assert.match(theme, /event\.target\.closest\("\.palette-strip"\)/);
  assert.match(theme, /const toDark = !currentDark\(\);/);
  assert.match(theme, /setTheme\(toDark\)/);
  assert.match(
    theme,
    /localStorage\.setItem\(THEME_STORAGE_KEY, dark \? DARK : LIGHT\)/,
  );
  assert.match(theme, /document\.dispatchEvent\(new Event\("themechange"\)\)/);
});

test("the theme changes first and the wheel paints the receipt", () => {
  const swap = theme.slice(
    theme.indexOf("function swap()"),
    theme.indexOf('document.addEventListener("click"'),
  );
  const turn = swap.slice(swap.indexOf("const outgoing = declaredPalette"));
  const order = [
    "const outgoing = declaredPalette(outgoingTheme === DARK)",
    "const incoming = declaredPalette(toDark)",
    "setTheme(toDark)",
    "paintWheels(wheels, frameAt(0))",
    "requestAnimationFrame(",
  ].map((step) => turn.indexOf(step));

  for (const [index, position] of order.entries()) {
    assert.ok(position >= 0, `the click path keeps ${index}`);
    if (index > 0) {
      assert.ok(
        order[index - 1] < position,
        `the click path keeps ${index} after ${index - 1}`,
      );
    }
  }
  assert.match(
    turn,
    /makeWheel\(target, outgoingTheme, target\.outgoing, incoming\)/,
    "the built wheel takes both declared palettes",
  );
  assert.match(
    turn,
    /setTheme\(toDark\);\s*\n\s*const wheels/,
    "the theme is applied before the wheel is built",
  );
});

test("a turn in flight ignores further clicks", () => {
  assert.match(theme, /function swap\(\) \{\s*if \(animating\) return;/);
});

test("reduced motion swaps the theme with no wheel", () => {
  const swap = theme.slice(
    theme.indexOf("function swap()"),
    theme.indexOf('document.addEventListener("click"'),
  );
  const reduced = swap.search(
    /if \(motionQuery\.matches\) \{\s*setTheme\(toDark\);\s*return;\s*\}/,
  );
  assert.ok(reduced >= 0, "the click path returns after applying the theme");
  assert.ok(
    reduced < swap.indexOf("strips().map"),
    "the wheel is never built when motion is reduced",
  );
});

test("enabling reduced motion mid-turn finishes it without a lock frame", () => {
  const listener = theme.slice(
    theme.indexOf('motionQuery.addEventListener("change"'),
  );
  assert.match(listener, /if \(motionQuery\.matches\) endTurn\?\.\(\);/);
  assert.doesNotMatch(listener, /frameAt\(TURN_MS\)/);
});

test("navigation finishes an in-flight turn and re-syncs the new strips", () => {
  assert.match(
    theme,
    /document\.addEventListener\("theme-sync", \(\) => \{\s*endTurn\?\.\(\);\s*sync\(\);/,
  );
});

test("the turn marks both strips busy and clears them together", () => {
  assert.match(theme, /control\.setAttribute\("aria-busy", "true"\)/);
  assert.match(theme, /control\.removeAttribute\("aria-busy"\)/);
  const finish = theme.slice(
    theme.indexOf("const finish = () =>"),
    theme.indexOf("endTurn = finish;"),
  );
  assert.match(finish, /animating = false;/);
  assert.match(finish, /endTurn = null;/);
  assert.match(finish, /setBusy\(false\)/);
  assert.match(finish, /viewport\.remove\(\)/);
});

test("an ended turn cannot clear the next one", () => {
  const finish = theme.slice(
    theme.indexOf("const finish = () =>"),
    theme.indexOf("endTurn = finish;"),
  );
  const draw = theme.slice(
    theme.indexOf("function draw(now)"),
    theme.indexOf("// One frame of warm-up"),
  );

  assert.match(finish, /if \(!animating \|\| endTurn !== finish\) return;/);
  assert.match(draw, /if \(!animating \|\| endTurn !== finish\) return;/);
});

test("the strips are resolved at the start of each turn", () => {
  assert.doesNotMatch(theme, /^const strips = /m);
  assert.match(
    theme,
    /function strips\(\) \{\s*return \[\.\.\.document\.querySelectorAll/,
  );
  assert.match(theme, /const targets = strips\(\)\.map/);
});

test("the wheel viewport is hidden from assistive technology", () => {
  assert.match(theme, /viewport\.setAttribute\("aria-hidden", "true"\)/);
});

test("the production strip carries none of the prototype's controls", () => {
  for (const leftover of [
    "data-preset",
    "force-reduced",
    "prototype",
    "presetName",
    "readout",
  ]) {
    assert.equal(theme.includes(leftover), false, `${leftover} is not shipped`);
  }
});

test("the wheel reads declared palettes, not the fading page", () => {
  // A switch starts the token fade before the wheel is built, so a computed
  // colour at that moment is a blend of the two palettes. The wheel must land
  // on the incoming palette, which only the stylesheet's declarations hold.
  assert.match(
    theme,
    /declaredTokens\(rules, selector, NOTCH_TOKENS, mediaApplies\)/,
    "the values come from the stylesheet's declared tokens",
  );
  assert.doesNotMatch(
    theme,
    /getComputedStyle/,
    "no palette is read from a fading element",
  );
  assert.match(
    theme,
    /function declaredPalette\(dark\) \{/,
    "a declared palette resolves per theme",
  );
  assert.match(
    theme,
    /if \(!outgoing \|\| !incoming\) \{[\s\S]*setTheme\(toDark\);\s*return;/,
    "an unreadable sheet switches without the wheel",
  );
  assert.match(
    theme,
    /const selector = dark \? `:root\[data-theme="\$\{DARK\}"\]` : ":root";/,
    "each theme is read from its own rule",
  );
  // The strip's colours are the token list the stylesheet paints, in order.
  for (const token of [
    "--ink",
    "--accent",
    "--accent-bright",
    "--sky-1",
    "--sky-2",
    "--sky-3",
    "--sky-4",
  ]) {
    assert.ok(
      theme.includes(`"${token}"`),
      `${token} is one of the strip's colours`,
    );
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
  const swap = theme.slice(
    theme.indexOf("function swap()"),
    theme.indexOf('document.addEventListener("click"'),
  );
  const turn = swap.slice(swap.indexOf("const targets = strips().map"));
  const measurePos = turn.indexOf("measureStrip(control)");
  const setThemePos = turn.indexOf("setTheme(toDark)");
  assert.ok(measurePos >= 0, "swap measures each strip via measureStrip()");
  assert.ok(setThemePos >= 0, "swap calls setTheme(toDark) after measuring");
  assert.ok(
    measurePos < setThemePos,
    "strip measurement runs before setTheme(toDark) mutates data-theme",
  );

  const makeWheel = theme.slice(
    theme.indexOf("function makeWheel("),
    theme.indexOf("function paintWheel("),
  );
  assert.doesNotMatch(
    makeWheel,
    /getBoundingClientRect/,
    "makeWheel performs no layout reads",
  );
});

test("declaredPalette caches non-null results and skips caching null", () => {
  const fn = theme.slice(
    theme.indexOf("function declaredPalette(dark)"),
    theme.indexOf("function mediaApplies("),
  );
  assert.match(
    fn,
    /const cached = paletteCache\.get\(dark\);\s*if \(cached\) return cached;/,
    "cached palettes return without walking document.styleSheets",
  );
  assert.match(
    fn,
    /if \(!colours\.every\(Boolean\)\) return null;/,
    "incomplete palettes return null before caching",
  );
  assert.match(
    fn,
    /paletteCache\.set\(dark, palette\);/,
    "resolved palettes are cached per theme",
  );
  assert.ok(
    fn.indexOf("if (!colours.every(Boolean)) return null;") <
      fn.indexOf("paletteCache.set(dark, palette);"),
    "null results are never stored in paletteCache",
  );
});

test("paintWheel composites the hairline bleed with scaleX and never writes --bleed", () => {
  const paintWheel = theme.slice(
    theme.indexOf("function paintWheel("),
    theme.indexOf("function paintWheels("),
  );
  assert.doesNotMatch(
    paintWheel,
    /--bleed/,
    "paintWheel does not write --bleed",
  );
  assert.match(
    paintWheel,
    /wheel\.size > 0 \? 1 \+ \(0\.5 \* curvature\) \/ wheel\.size : 1/,
    "bleedScale guards against zero-width strips",
  );
  assert.match(
    paintWheel,
    /scaleX\(\$\{bleedScale\.toFixed\(5\)\}\)/,
    "paintWheel appends scaleX to notch.el.style.transform",
  );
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
      ["theme.js", theme],
      ["shell.sh", shell],
    ]) {
      assert.doesNotMatch(
        source,
        /prefers-color-scheme/,
        `${name} stays manual`,
      );
    }
  });
});
