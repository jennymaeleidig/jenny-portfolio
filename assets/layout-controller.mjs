/**
 * Header and footer layout: when the text line and the palette strip cannot
 * share one row, the region stacks and moves the motion toggle between the
 * palette and the text. Browser dependencies are injected so the decision and
 * its resize and navigation updates can be tested directly.
 */

// Mirrors the surviving narrow-screen stacked CSS in assets/site.css.
const NARROW_QUERY = "(max-width: 560px)";
const TOGGLE_MIN_WIDTH = 24;
const REM_FALLBACK = 16;
const TOLERANCE = 0.5;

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

  function textElements(region) {
    if (region.classList.contains("site-header")) {
      const nav = region.querySelector("nav");
      return nav ? [...nav.querySelectorAll("a")] : [];
    }
    return [
      ...region.querySelectorAll("a"),
      ...region.querySelectorAll(".site-separator"),
      ...region.querySelectorAll(".site-location"),
    ];
  }

  function stripWidth(strip) {
    if (!strip) return 0;
    const children = strip.children
      ? [...strip.children]
      : [...strip.childNodes].filter((child) => child?.classList);
    const squares = children.filter(
      (child) => !child.classList?.contains("wheel-viewport"),
    );
    if (squares.length === 0) return strip.getBoundingClientRect().width;
    return squares.reduce(
      (sum, square) => sum + square.getBoundingClientRect().width,
      0,
    );
  }

  function isStacked(region) {
    if (narrow?.matches) return true;
    const regionWidth = region.getBoundingClientRect().width;
    if (!regionWidth) return false;

    const strip = region.querySelector(".palette-strip");
    const rootStyle = styleOf(document.documentElement);
    const rem = px(rootStyle, "fontSize", REM_FALLBACK) || REM_FALLBACK;
    const available = regionWidth - stripWidth(strip) - TOGGLE_MIN_WIDTH - rem;

    const pieces = textElements(region);
    if (pieces.length === 0) return false;
    const gapContainer = region.classList.contains("site-header")
      ? region.querySelector("nav")
      : region;
    const gap = px(styleOf(gapContainer), "columnGap", 0);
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
      if (isStacked(region)) region.setAttribute("data-stacked", "");
      else region.removeAttribute("data-stacked");
    }
  }

  const resizeObserver =
    typeof ResizeObserverCtor === "function"
      ? new ResizeObserverCtor(update)
      : null;

  function bind() {
    resizeObserver?.disconnect();
    regions.length = 0;
    for (const selector of [".site-header", ".site-footer"]) {
      for (const region of document.querySelectorAll(selector)) {
        regions.push(region);
      }
    }
    if (resizeObserver) {
      for (const region of regions) {
        resizeObserver.observe(region);
        const strip = region.querySelector(".palette-strip");
        const toggle = region.querySelector(".sky-toggle");
        if (strip) resizeObserver.observe(strip);
        if (toggle) resizeObserver.observe(toggle);
      }
    }
    update();
  }

  const onResize = () => (resizeObserver ? undefined : update());
  const onSync = () => bind();

  bind();
  window.addEventListener("resize", onResize);
  document.addEventListener("sky-sync", onSync);
  narrow?.addEventListener?.("change", update);
  if (document.fonts?.ready?.then) {
    document.fonts.ready.then(update).catch(() => {});
  }

  function destroy() {
    resizeObserver?.disconnect();
    window.removeEventListener("resize", onResize);
    document.removeEventListener("sky-sync", onSync);
    narrow?.removeEventListener?.("change", update);
  }

  return { update, destroy };
}
