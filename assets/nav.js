/**
 * Client-side navigation, as progressive enhancement.
 *
 * The sky is a fixed canvas outside the sheet. Reloading the document restarts
 * it, which reads as a flash of bare paper between pages. Swapping the page body
 * in place keeps the same canvas running, so the sky carries across internal
 * links without a repaint. Every link is a real link: without this file, or
 * when a fetch fails, the browser navigates normally.
 *
 * The swap is intentionally narrow. Head, styles, footer and scripts stay put;
 * the header and the page body are replaced, and the title and history entry
 * change with them.
 */

const sheet = document.querySelector("main");
const announcer = document.getElementById("route-announcer");
const viewTransitions = typeof document.startViewTransition === "function";
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

// The header sits outside <main>, so it keeps the previous page's current link
// unless the swapped-in document's header is carried over too.
function syncHeader(nextDocument) {
  const currentHeader = document.querySelector(".site-header");
  const nextHeader = nextDocument.querySelector(".site-header");
  if (!currentHeader || !nextHeader) return;
  currentHeader.replaceChildren(...nextHeader.childNodes);
}

let controller = null;
let activeRoute = location.pathname + location.search;

function isPageLink(link, event) {
  if (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return false;
  }
  if (link.target && link.target !== "_self") return false;
  if (link.hasAttribute("download")) return false;

  const url = new URL(link.href, location.href);
  if (url.origin !== location.origin) return false;
  if (url.pathname.startsWith("/assets/")) return false;
  // A path that is not a page keeps its ordinary download/open behaviour.
  // Routes are either "/" or end in a slash.
  if (url.pathname !== "/" && !url.pathname.endsWith("/")) return false;
  // Same-page fragment jumps (such as the skip link) keep native browser
  // scrolling and focus behaviour.
  if (
    url.hash &&
    url.pathname === location.pathname &&
    url.search === location.search
  ) {
    return false;
  }

  return true;
}

let announceFrame = 0;

function announceRoute(text) {
  if (!announcer || !text) return;
  cancelAnimationFrame(announceFrame);
  announcer.textContent = "";
  announceFrame = requestAnimationFrame(() => {
    announcer.textContent = text;
  });
}

function focusMain() {
  const heading = /** @type {HTMLElement | null} */ (sheet.querySelector("h1"));
  const target = heading ?? sheet;
  target.setAttribute("tabindex", "-1");
  target.focus({ preventScroll: true });
}

function rememberScroll() {
  history.replaceState({ ...history.state, scrollY: window.scrollY }, "");
}

let scrollTimer = 0;
window.addEventListener(
  "scroll",
  () => {
    clearTimeout(scrollTimer);
    scrollTimer = window.setTimeout(rememberScroll, 100);
  },
  { passive: true },
);

async function navigate(url, { push = true, scrollY = 0 } = {}) {
  controller?.abort();
  const request = new AbortController();
  controller = request;

  try {
    const response = await fetch(url, {
      signal: request.signal,
      headers: { Accept: "text/html" },
    });
    if (!response.ok) throw new Error(`navigation failed: ${response.status}`);

    const html = await response.text();
    const nextDocument = new DOMParser().parseFromString(html, "text/html");
    const next = nextDocument.querySelector("main");
    if (!next) throw new Error("navigation failed: no main element");

    const swap = () => {
      document.title = nextDocument.title;
      sheet.replaceChildren(...next.childNodes);
      syncHeader(nextDocument);
      document.dispatchEvent(new Event("theme-sync"));
      focusMain();
    };

    if (push) history.pushState({ scrollY }, "", url);
    activeRoute = location.pathname + location.search;

    if (viewTransitions && !reducedMotion.matches) {
      await document.startViewTransition(swap).finished;
    } else {
      swap();
    }

    const heading = sheet.querySelector("h1");
    const announcement =
      heading?.textContent?.trim() || nextDocument.title.trim();
    announceRoute(announcement);

    window.scrollTo(0, scrollY);
  } catch (error) {
    if (error.name !== "AbortError") location.assign(url);
  } finally {
    if (controller === request) controller = null;
  }
}

document.addEventListener("click", (event) => {
  if (event.defaultPrevented) return;
  if (!(event.target instanceof Element)) return;
  const link = /** @type {HTMLAnchorElement | null} */ (
    event.target.closest("a[href]")
  );
  if (!link || !isPageLink(link, event)) return;

  event.preventDefault();

  // The link to the page already on screen is not a reload. Swapping it back in
  // would throw away the reader's scroll for nothing.
  const url = new URL(link.href, location.href);
  if (url.pathname === location.pathname && url.search === location.search)
    return;

  rememberScroll();
  navigate(link.href);
});

window.addEventListener("popstate", (event) => {
  const nextRoute = location.pathname + location.search;
  if (nextRoute === activeRoute) return;
  activeRoute = nextRoute;
  navigate(location.href, { push: false, scrollY: event.state?.scrollY ?? 0 });
});

// Remember where the reader was so Back can return them there.
rememberScroll();

// The career record folds its entries into <details>. Closed ones would print
// as bare summaries, so open every record for the print dialog and put back
// the ones that were closed afterwards.
const reopened = [];

window.addEventListener("beforeprint", () => {
  reopened.length = 0;
  for (const details of /** @type {NodeListOf<HTMLDetailsElement>} */ (
    document.querySelectorAll("details:not([open])")
  )) {
    reopened.push(details);
    details.open = true;
  }
});

window.addEventListener("afterprint", () => {
  for (const details of reopened) details.open = false;
  reopened.length = 0;
});
