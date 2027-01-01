/**
 * The palette strip controller, with browser dependencies injected so strip
 * sync, palette lookup, wheel turns, and error recovery can be tested directly.
 */

import {
  DARK,
  LIGHT,
  THEME_STORAGE_KEY,
  declaredTokens,
  isDark,
} from "./theme-core.mjs";
import {
  ANGLE_PER_NOTCH,
  NOTCH_COUNT,
  PINCH_DEPTH,
  TURN_MS,
  frameAt,
  planTurn,
} from "./wheel-core.mjs";

const HALF_NOTCHES = (NOTCH_COUNT - 1) / 2;

/** The strip's colours, in its CSS order. The stylesheet declares the values. */
export const NOTCH_TOKENS = [
  "--ink",
  "--accent",
  "--accent-bright",
  "--sky-1",
  "--sky-2",
  "--sky-3",
  "--sky-4",
];

/**
 * @typedef {{
 *   control: Element,
 *   role: "header" | "footer",
 *   outgoing: string[],
 *   size: number,
 *   pitch: number,
 * }} Target
 * @typedef {{
 *   el: HTMLSpanElement,
 *   group: number,
 *   flatOffset: number,
 *   wheelOffset: number,
 * }} Notch
 * @typedef {{
 *   control: Element,
 *   viewport: HTMLSpanElement,
 *   stage: HTMLSpanElement,
 *   notches: Notch[],
 *   size: number,
 *   pitch: number,
 *   plan: import("./wheel-core.mjs").Plan,
 * }} Wheel
 */

/**
 * @param {object} deps
 * @param {Document} deps.document
 * @param {Window} deps.window
 * @param {Storage} [deps.localStorage]
 * @param {Performance} [deps.performance]
 * @param {typeof globalThis.requestAnimationFrame} [deps.requestAnimationFrame]
 * @param {typeof globalThis.Event} [deps.Event]
 * @param {typeof globalThis.Element} [deps.Element]
 */
export function createThemeController({
  document,
  window,
  localStorage = window.localStorage,
  performance = window.performance ?? globalThis.performance,
  requestAnimationFrame = typeof window.requestAnimationFrame === "function"
    ? window.requestAnimationFrame.bind(window)
    : globalThis.requestAnimationFrame,
  Event = window.Event ?? globalThis.Event,
  Element = window.Element ?? globalThis.Element,
}) {
  const root = document.documentElement;
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  let animating = false;
  /** @type {(() => void) | null} */
  let endTurn = null;

  function currentDark() {
    return isDark(root.dataset.theme);
  }

  function strips() {
    return [...document.querySelectorAll(".palette-strip")];
  }

  function sync() {
    const dark = currentDark();
    for (const control of strips()) {
      // The name is the thing the button controls, so it never changes; a label
      // naming the next action would contradict the pressed state.
      control.setAttribute("aria-pressed", String(dark));
    }
  }

  /** @param {boolean} dark */
  function setTheme(dark) {
    if (dark) root.dataset.theme = DARK;
    else delete root.dataset.theme;

    try {
      localStorage.setItem(THEME_STORAGE_KEY, dark ? DARK : LIGHT);
    } catch {
      // A blocked storage leaves the choice for this page only.
    }

    sync();
    document.dispatchEvent(new Event("themechange"));
  }

  /**
   * A conditional block answers only when its media query currently matches, so
   * the print palette never answers a screen read.
   *
   * @param {import("./theme-core.mjs").TokenRule} rule
   */
  function mediaApplies(rule) {
    const media = rule.media;
    return !media || window.matchMedia(media.mediaText).matches;
  }

  /** @type {Map<boolean, string[]>} */
  const paletteCache = new Map();

  /**
   * The palette strip's seven colours as the stylesheet declares them for a
   * theme, in strip order.
   *
   * @param {boolean} dark
   * @returns {string[] | null} null when a sheet's rules cannot be read, or when
   * the rules in force declare fewer than the seven tokens
   */
  function declaredPalette(dark) {
    const cached = paletteCache.get(dark);
    if (cached) return cached;

    const selector = dark ? `:root[data-theme="${DARK}"]` : ":root";
    /** @type {CSSRule[]} */
    const rules = [];

    for (const sheet of document.styleSheets) {
      try {
        rules.push(...sheet.cssRules);
      } catch {
        return null;
      }
    }

    const declared = declaredTokens(
      rules,
      selector,
      NOTCH_TOKENS,
      mediaApplies,
    );
    const colours = NOTCH_TOKENS.map((token) => declared.get(token));
    if (!colours.every(Boolean)) return null;

    const palette = /** @type {string[]} */ (colours);
    paletteCache.set(dark, palette);
    return palette;
  }

  /**
   * @param {Element} control
   * @returns {"header" | "footer"}
   */
  function roleOf(control) {
    return control.closest(".site-footer") ? "footer" : "header";
  }

  /**
   * Read a strip's square size and pitch before mutating the DOM.
   *
   * A row that butts its squares edge to edge lays out at the square's own
   * width; a row that spreads them across the sheet lays out at the distance
   * between two squares, so the notches land where the squares sit.
   *
   * @param {Element} control
   * @returns {{ size: number, pitch: number }}
   */
  function measureStrip(control) {
    const rects = [...control.querySelectorAll(":scope > span")].map((square) =>
      square.getBoundingClientRect(),
    );
    const size = rects[0]?.width ?? 0;
    const xs = rects.map((rect) => rect.x).sort((a, b) => a - b);
    const measured =
      // pi-lens-ignore: prefer-at-js -- the [length - 1] form is the local idiom
      xs.length > 1 ? (xs[xs.length - 1] - xs[0]) / (xs.length - 1) : size;
    // A single square or overlapping boxes would measure a pitch below the
    // square's own width; the row never lays out tighter than its squares.
    return { size, pitch: Math.max(measured, size) };
  }

  /**
   * Build fourteen notches onto a wheel inside the strip's reserved box.
   *
   * @param {Target} target
   * @param {import("./wheel-core.mjs").Theme} outgoingTheme
   * @param {string[]} outgoing
   * @param {string[]} incoming
   * @returns {Wheel}
   */
  function makeWheel(target, outgoingTheme, outgoing, incoming) {
    const { control, role, size, pitch } = target;
    const plan = planTurn(pitch, outgoingTheme, role);
    const reversed = role === "footer";

    const viewport = document.createElement("span");
    viewport.className = "wheel-viewport";
    viewport.setAttribute("aria-hidden", "true");
    const stage = document.createElement("span");
    stage.className = "wheel-stage";
    viewport.append(stage);

    /** @type {Notch[]} */
    const notches = [];

    /** @param {number} group @param {string[]} colors */
    const buildGroup = (group, colors) => {
      for (let index = 0; index < NOTCH_COUNT; index += 1) {
        const el = document.createElement("span");
        el.className = "wheel-notch";
        el.style.setProperty(
          "--notch-color",
          colors[reversed ? NOTCH_COUNT - 1 - index : index],
        );
        el.style.width = `${size}px`;
        el.style.height = `${size}px`;
        el.style.marginLeft = `${-size / 2}px`;
        el.style.marginTop = `${-size / 2}px`;
        stage.append(el);

        notches.push({
          el,
          group,
          flatOffset: index - HALF_NOTCHES,
          wheelOffset:
            index - HALF_NOTCHES + (group === 0 ? 0 : plan.incomingOffset),
        });
      }
    };

    buildGroup(0, outgoing);
    buildGroup(1, incoming);
    control.append(viewport);
    control.classList.add("is-wheeling");

    return {
      control,
      viewport,
      stage,
      notches,
      size,
      pitch,
      plan,
    };
  }

  /**
   * @param {Wheel} wheel
   * @param {import("./wheel-core.mjs").Frame} frame
   */
  function paintWheel(wheel, frame) {
    wheel.stage.style.transform = `translateZ(${(
      -PINCH_DEPTH * frame.pinch
    ).toFixed(2)}px)`;

    for (const notch of wheel.notches) {
      const curvature =
        notch.group === 0 ? frame.curvature : frame.incomingCurvature;
      const angle =
        notch.wheelOffset * ANGLE_PER_NOTCH +
        wheel.plan.rotation * frame.progress;
      const radians = (angle * Math.PI) / 180;
      const flatX = notch.flatOffset * wheel.pitch;
      const cylinderX = wheel.plan.radius * Math.sin(radians);
      const cylinderZ = wheel.plan.radius * (Math.cos(radians) - 1);
      const x = (1 - curvature) * flatX + curvature * cylinderX;
      const z = curvature * cylinderZ;

      const bleedScale =
        wheel.size > 0 ? 1 + (0.5 * curvature) / wheel.size : 1;

      notch.el.style.transform = `translate3d(${x.toFixed(
        2,
      )}px, 0, ${z.toFixed(2)}px) rotateY(${(curvature * angle).toFixed(
        2,
      )}deg) scaleX(${bleedScale.toFixed(5)})`;
      notch.el.style.opacity = String(
        notch.group === 0 ? frame.outgoingOpacity : frame.incomingOpacity,
      );
    }
  }

  /**
   * @param {Wheel[]} wheels
   * @param {import("./wheel-core.mjs").Frame} frame
   */
  function paintWheels(wheels, frame) {
    for (const wheel of wheels) paintWheel(wheel, frame);
  }

  /** @param {boolean} busy */
  function setBusy(busy) {
    for (const control of strips()) {
      if (busy) control.setAttribute("aria-busy", "true");
      else control.removeAttribute("aria-busy");
    }
  }

  function swap() {
    if (animating) return;

    const outgoingTheme = currentDark() ? DARK : LIGHT;
    const toDark = !currentDark();

    if (motionQuery.matches) {
      setTheme(toDark);
      return;
    }

    const outgoing = declaredPalette(outgoingTheme === DARK);
    const incoming = declaredPalette(toDark);
    if (!outgoing || !incoming) {
      // A sheet whose rules cannot be read would give the wheel the fading
      // page's colours instead of the palettes, so switch without it.
      setTheme(toDark);
      return;
    }

    // Resolve and measure the strips per turn before mutating the theme or DOM:
    // client-side navigation replaces the header, and batching reads avoids
    // forcing synchronous layouts.
    const targets = strips().map((control) => ({
      control,
      role: roleOf(control),
      outgoing,
      ...measureStrip(control),
    }));

    /** @type {Wheel[]} */
    const wheels = [];
    animating = true;

    try {
      setTheme(toDark);

      for (const target of targets) {
        wheels.push(
          makeWheel(target, outgoingTheme, target.outgoing, incoming),
        );
      }

      setBusy(true);
      paintWheels(wheels, frameAt(0));

      let startTime = 0;
      let resting = false;

      const finish = () => {
        if (!animating || endTurn !== finish) return;
        for (const wheel of wheels) {
          wheel.control.classList.remove("is-wheeling");
          wheel.viewport.remove();
        }
        setBusy(false);
        animating = false;
        endTurn = null;
      };

      endTurn = finish;

      /** @param {number} now */
      function draw(now) {
        if (!animating || endTurn !== finish) return;
        const elapsed = now - startTime;

        if (elapsed >= TURN_MS) {
          if (!resting) {
            resting = true;
            paintWheels(wheels, frameAt(TURN_MS));
            requestAnimationFrame(finish);
          }
          return;
        }

        paintWheels(wheels, frameAt(elapsed));
        requestAnimationFrame(draw);
      }

      // One frame of warm-up after the flat outgoing frame, then one clock for
      // both strips.
      requestAnimationFrame(() => {
        if (!animating || endTurn !== finish) return;
        startTime = performance.now();
        requestAnimationFrame(draw);
      });
    } catch (error) {
      for (const wheel of wheels) {
        wheel.control.classList.remove("is-wheeling");
        wheel.viewport.remove();
      }
      for (const target of targets) {
        target.control.classList.remove("is-wheeling");
        for (const viewport of target.control.querySelectorAll(
          ".wheel-viewport",
        )) {
          viewport.remove();
        }
      }
      try {
        setBusy(false);
      } catch {
        // Always release the animation lock even if clearing aria-busy throws.
      }
      animating = false;
      endTurn = null;
      throw error;
    }
  }

  /** @param {MouseEvent} event */
  const onClick = (event) => {
    if (!(event.target instanceof Element)) return;
    const control = event.target.closest(".palette-strip");
    if (!control) return;
    event.preventDefault();
    swap();
  };
  document.addEventListener("click", onClick);

  const onThemeSync = () => {
    endTurn?.();
    sync();
  };
  document.addEventListener("theme-sync", onThemeSync);

  const onMotionChange = () => {
    if (motionQuery.matches) endTurn?.();
  };
  motionQuery.addEventListener("change", onMotionChange);

  sync();

  function destroy() {
    endTurn?.();
    document.removeEventListener("click", onClick);
    document.removeEventListener("theme-sync", onThemeSync);
    motionQuery.removeEventListener("change", onMotionChange);
  }

  return {
    sync,
    swap,
    declaredPalette,
    destroy,
  };
}
