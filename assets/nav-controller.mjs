/**
 * Client-side navigation controller, with browser dependencies injected so
 * navigation, scroll restoration, and print handling can be tested directly.
 *
 * The swap is intentionally narrow. Head, styles, footer and scripts stay put;
 * the header and the page body are replaced, and the title and history entry
 * change with them.
 */

/**
 * @param {object} deps
 * @param {Document} deps.document
 * @param {Window} deps.window
 * @param {History} [deps.history]
 * @param {Location} [deps.location]
 * @param {typeof globalThis.fetch} [deps.fetch]
 * @param {typeof globalThis.DOMParser} [deps.DOMParser]
 * @param {typeof globalThis.AbortController} [deps.AbortController]
 * @param {typeof globalThis.Event} [deps.Event]
 * @param {typeof globalThis.Element} [deps.Element]
 * @param {typeof globalThis.setTimeout} [deps.setTimeout]
 * @param {typeof globalThis.clearTimeout} [deps.clearTimeout]
 * @param {typeof globalThis.requestAnimationFrame} [deps.requestAnimationFrame]
 * @param {typeof globalThis.cancelAnimationFrame} [deps.cancelAnimationFrame]
 */
export function createNavController({
  document,
  window,
  history = window.history,
  location = window.location,
  fetch = typeof window.fetch === "function"
    ? window.fetch.bind(window)
    : globalThis.fetch,
  DOMParser = window.DOMParser ?? globalThis.DOMParser,
  AbortController = window.AbortController ?? globalThis.AbortController,
  Event = window.Event ?? globalThis.Event,
  Element = window.Element ?? globalThis.Element,
  setTimeout = typeof window.setTimeout === "function"
    ? window.setTimeout.bind(window)
    : globalThis.setTimeout,
  clearTimeout = typeof window.clearTimeout === "function"
    ? window.clearTimeout.bind(window)
    : globalThis.clearTimeout,
  requestAnimationFrame = typeof window.requestAnimationFrame === "function"
    ? window.requestAnimationFrame.bind(window)
    : globalThis.requestAnimationFrame,
  cancelAnimationFrame = typeof window.cancelAnimationFrame === "function"
    ? window.cancelAnimationFrame.bind(window)
    : globalThis.cancelAnimationFrame,
}) {
  const sheet = document.querySelector("main");
  const announcer = document.getElementById("route-announcer");
  const viewTransitions = typeof document.startViewTransition === "function";
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  // The header sits outside <main>, so it keeps the previous page's current link
  // unless the swapped-in document's header is carried over too.
  /** @param {Document} nextDocument */
  function syncHeader(nextDocument) {
    const currentHeader = document.querySelector(".site-header");
    const nextHeader = nextDocument.querySelector(".site-header");
    if (!currentHeader || !nextHeader) return;
    currentHeader.replaceChildren(...nextHeader.childNodes);
  }

  /** @type {AbortController | null} */
  let controller = null;
  let activeRoute = location.pathname + location.search;

  /**
   * @param {HTMLAnchorElement} link
   * @param {MouseEvent} event
   */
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

    return true;
  }

  let announceFrame = 0;

  /** @param {string} text */
  function announceRoute(text) {
    if (!announcer || !text) return;
    cancelAnimationFrame(announceFrame);
    announcer.textContent = "";
    announceFrame = requestAnimationFrame(() => {
      announcer.textContent = text;
    });
  }

  function focusMain() {
    if (!sheet) return;
    const heading = /** @type {HTMLElement | null} */ (
      sheet.querySelector("h1")
    );
    const target = heading ?? sheet;
    target.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: true });
  }

  function rememberScroll() {
    history.replaceState({ ...history.state, scrollY: window.scrollY }, "");
  }

  let scrollTimer = 0;
  const onScroll = () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(rememberScroll, 100);
  };
  window.addEventListener("scroll", onScroll, { passive: true });

  /**
   * @param {string} url
   * @param {{ push?: boolean, scrollY?: number }} [options]
   */
  async function navigate(url, { push = true, scrollY = 0 } = {}) {
    controller?.abort();
    const request = new AbortController();
    controller = request;

    try {
      const response = await fetch(url, {
        signal: request.signal,
        headers: { Accept: "text/html" },
      });
      if (!response.ok)
        throw new Error(`navigation failed: ${response.status}`);

      const html = await response.text();
      const nextDocument = new DOMParser().parseFromString(html, "text/html");
      const next = nextDocument.querySelector("main");
      if (!next || !sheet)
        throw new Error("navigation failed: no main element");

      const swap = () => {
        document.title = nextDocument.title;
        sheet.replaceChildren(...next.childNodes);
        syncHeader(nextDocument);
        document.dispatchEvent(new Event("theme-sync"));
        document.dispatchEvent(new Event("sky-sync"));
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

  /** @param {MouseEvent} event */
  const onClick = (event) => {
    if (event.defaultPrevented) return;
    if (!(event.target instanceof Element)) return;
    const link = /** @type {HTMLAnchorElement | null} */ (
      event.target.closest("a[href]")
    );
    if (!link || !isPageLink(link, event)) return;

    // A same-page link with a different fragment keeps default browser
    // navigation; a click on the exact URL already on screen is a no-op so
    // swapping does not throw away the reader's scroll for nothing.
    const url = new URL(link.href, location.href);
    if (url.pathname === location.pathname && url.search === location.search) {
      if (url.hash === location.hash) {
        event.preventDefault();
        return;
      }
      if (url.hash) return;
    }

    event.preventDefault();
    rememberScroll();
    navigate(link.href);
  };
  document.addEventListener("click", onClick);

  /** @param {PopStateEvent} event */
  const onPopState = (event) => {
    const nextRoute = location.pathname + location.search;
    if (nextRoute === activeRoute) return;
    activeRoute = nextRoute;
    navigate(location.href, {
      push: false,
      scrollY: event.state?.scrollY ?? 0,
    });
  };
  window.addEventListener("popstate", onPopState);

  // Remember where the reader was so Back can return them there.
  rememberScroll();

  // The career record folds its entries into <details>. Closed ones would print
  // as bare summaries, so open every record for the print dialog and put back
  // the ones that were closed afterwards.
  /** @type {HTMLDetailsElement[]} */
  const reopened = [];

  const onBeforePrint = () => {
    reopened.length = 0;
    for (const details of /** @type {NodeListOf<HTMLDetailsElement>} */ (
      document.querySelectorAll("details:not([open])")
    )) {
      reopened.push(details);
      details.open = true;
    }
  };
  window.addEventListener("beforeprint", onBeforePrint);

  const onAfterPrint = () => {
    for (const details of reopened) details.open = false;
    reopened.length = 0;
  };
  window.addEventListener("afterprint", onAfterPrint);

  function destroy() {
    clearTimeout(scrollTimer);
    cancelAnimationFrame(announceFrame);
    controller?.abort();
    controller = null;
    window.removeEventListener("scroll", onScroll);
    document.removeEventListener("click", onClick);
    window.removeEventListener("popstate", onPopState);
    window.removeEventListener("beforeprint", onBeforePrint);
    window.removeEventListener("afterprint", onAfterPrint);
  }

  return {
    navigate,
    rememberScroll,
    isPageLink,
    destroy,
  };
}
