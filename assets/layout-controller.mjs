/**
 * Header and footer layout: when the text line and the palette strip cannot
 * share one row, the region stacks and moves the motion toggle between the
 * palette and the text. Browser dependencies are injected so the decision and
 * its resize and navigation updates can be tested directly.
 */

// Keep these in step with assets/site.css; tests/layout.test.mjs guards drift.
export const NARROW_QUERY = "(max-width: 560px)";
export const TOGGLE_MIN_WIDTH = 24;
const REM_FALLBACK = 16;
const TOLERANCE = 0.5;

const REGION_KINDS = [
  {
    selector: ".site-header",
    textElements: (region) => {
      const nav = region.querySelector("nav");
      return nav ? [...nav.querySelectorAll("a")] : [];
    },
    gapContainer: (region) => region.querySelector("nav"),
  },
  {
    selector: ".site-footer",
    textElements: (region) => [
      ...region.querySelectorAll("a"),
      ...region.querySelectorAll(".site-separator"),
      ...region.querySelectorAll(".site-location"),
    ],
    gapContainer: (region) => region,
  },
];

/**
 * @param {object} deps
 * @param {Document} deps.document
 * @param {Window} deps.window
 * @param {typeof globalThis.ResizeObserver} [deps.ResizeObserver]
 * @param {typeof globalThis.getComputedStyle} [deps.getComputedStyle]
 */
export function createLayoutController({
  document,
  window,
  ResizeObserver: ResizeObserverCtor = window.ResizeObserver ??
    globalThis.ResizeObserver,
  getComputedStyle = window.getComputedStyle ??
    globalThis.getComputedStyle?.bind(globalThis),
}) {
  const narrow =
    typeof window.matchMedia === "function"
      ? window.matchMedia(NARROW_QUERY)
      : null;
  /** @type {Array<{ element: Element, kind: (typeof REGION_KINDS)[number] }>} */
  const regions = [];

  function styleOf(element) {
    if (!element || typeof getComputedStyle !== "function") return null;
    return getComputedStyle(element);
  }

  function px(style, property, fallback = 0) {
    if (!style) return fallback;
    const value = Number.parseFloat(style[property]);
    return Number.isFinite(value) ? value : fallback;
  }

  function stripWidth(strip) {
    if (!strip) return 0;
    const squares = [...strip.children].filter(
      (child) => !child.classList?.contains("wheel-viewport"),
    );
    if (squares.length === 0) return strip.getBoundingClientRect().width;
    return squares.reduce(
      (sum, square) => sum + square.getBoundingClientRect().width,
      0,
    );
  }

  function isStacked({ element, kind }) {
    if (narrow?.matches) return true;
    const regionWidth = element.getBoundingClientRect().width;
    if (!regionWidth) return false;

    const strip = element.querySelector(".palette-strip");
    const rootStyle = styleOf(document.documentElement);
    const rem = px(rootStyle, "fontSize", REM_FALLBACK) || REM_FALLBACK;
    const available = regionWidth - stripWidth(strip) - TOGGLE_MIN_WIDTH - rem;

    const pieces = kind.textElements(element);
    if (pieces.length === 0) return false;
    const gap = px(styleOf(kind.gapContainer(element)), "columnGap", 0);
    const textWidth =
      pieces.reduce(
        (sum, piece) => sum + piece.getBoundingClientRect().width,
        0,
      ) +
      gap * Math.max(0, pieces.length - 1);

    return textWidth > available + TOLERANCE;
  }

  function update() {
    for (const region of regions) {
      if (isStacked(region)) region.element.setAttribute("data-stacked", "");
      else region.element.removeAttribute("data-stacked");
    }
  }

  const resizeObserver =
    typeof ResizeObserverCtor === "function"
      ? new ResizeObserverCtor(update)
      : null;

  function bind() {
    resizeObserver?.disconnect();
    regions.length = 0;
    for (const kind of REGION_KINDS) {
      for (const element of document.querySelectorAll(kind.selector)) {
        regions.push({ element, kind });
      }
    }
    if (resizeObserver) {
      for (const { element } of regions) {
        resizeObserver.observe(element);
        const strip = element.querySelector(".palette-strip");
        const toggle = element.querySelector(".sky-toggle");
        if (strip) resizeObserver.observe(strip);
        if (toggle) resizeObserver.observe(toggle);
      }
    }
    update();
  }

  function onWindowResize() {
    if (!resizeObserver) update();
  }
  const onSync = () => bind();

  bind();
  window.addEventListener("resize", onWindowResize);
  document.addEventListener("sky-sync", onSync);
  narrow?.addEventListener?.("change", update);
  if (document.fonts?.ready?.then) {
    document.fonts.ready.then(update).catch(() => {});
  }

  function destroy() {
    resizeObserver?.disconnect();
    window.removeEventListener("resize", onWindowResize);
    document.removeEventListener("sky-sync", onSync);
    narrow?.removeEventListener?.("change", update);
  }

  return { update, destroy };
}
