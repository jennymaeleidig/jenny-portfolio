// Lightweight DOM, event, timer, and browser fakes for controller runtime tests.

export class FakeEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.target = init.target ?? null;
    this.defaultPrevented = Boolean(init.defaultPrevented);
    this.button = init.button ?? 0;
    this.metaKey = Boolean(init.metaKey);
    this.ctrlKey = Boolean(init.ctrlKey);
    this.shiftKey = Boolean(init.shiftKey);
    this.altKey = Boolean(init.altKey);
    this.state = init.state ?? null;
  }

  preventDefault() {
    this.defaultPrevented = true;
  }
}

export class FakeEventTarget {
  constructor() {
    /** @type {Map<string, Set<Function>>} */
    this._listeners = new Map();
  }

  addEventListener(type, listener) {
    let bucket = this._listeners.get(type);
    if (!bucket) {
      bucket = new Set();
      this._listeners.set(type, bucket);
    }
    bucket.add(listener);
  }

  removeEventListener(type, listener) {
    this._listeners.get(type)?.delete(listener);
  }

  dispatchEvent(event) {
    if (!event.target) event.target = this;
    const bucket = this._listeners.get(event.type);
    if (!bucket) return !event.defaultPrevented;
    for (const listener of [...bucket]) {
      listener(event);
    }
    return !event.defaultPrevented;
  }
}

class FakeClassList {
  /** @param {FakeElement} element */
  constructor(element) {
    this._element = element;
    this._set = new Set();
  }

  _syncFromClassName(value) {
    this._set = new Set(
      String(value ?? "")
        .split(/\s+/)
        .filter(Boolean),
    );
  }

  add(...names) {
    for (const name of names) {
      if (name) this._set.add(name);
    }
  }

  remove(...names) {
    for (const name of names) {
      this._set.delete(name);
    }
  }

  contains(name) {
    return this._set.has(name);
  }

  toString() {
    return [...this._set].join(" ");
  }
}

class FakeStyle {
  constructor() {
    /** @type {Map<string, string>} */
    this._props = new Map();
    this.width = "";
    this.height = "";
    this.marginLeft = "";
    this.marginTop = "";
    this.transform = "";
    this.opacity = "";
  }

  setProperty(name, value) {
    this._props.set(name, String(value));
  }

  getPropertyValue(name) {
    return this._props.get(name) ?? "";
  }
}

export class FakeElement extends FakeEventTarget {
  /**
   * @param {string} tagName
   * @param {object} [options]
   */
  constructor(tagName, options = {}) {
    super();
    this.tagName = tagName.toUpperCase();
    this.attributes = new Map();
    this.dataset = { ...(options.dataset ?? {}) };
    this.style = new FakeStyle();
    this.classList = new FakeClassList(this);
    /** @type {FakeElement | null} */
    this.parentNode = null;
    /** @type {FakeElement[]} */
    this.childNodes = [];
    this.id = options.id ?? "";
    this.textContent = options.textContent ?? "";
    this.href = options.href ?? "";
    this.target = options.target ?? "";
    this.width = options.width ?? 0;
    this.height = options.height ?? 0;
    this.open = Boolean(options.open);
    this.focusCalls = [];
    this._rect = options.rect ?? {
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 100,
      bottom: 100,
      width: 100,
      height: 100,
    };
    this._getContext = options.getContext ?? null;

    if (options.id) {
      this.setAttribute("id", options.id);
    }
    if (options.className) {
      this.className = options.className;
    }
    if (options.href) {
      this.setAttribute("href", options.href);
    }
    if (options.attributes) {
      for (const [name, value] of Object.entries(options.attributes)) {
        this.setAttribute(name, value);
      }
    }
  }

  get className() {
    return this.classList.toString();
  }

  set className(value) {
    this.classList._syncFromClassName(value);
  }

  setAttribute(name, value) {
    const str = String(value);
    this.attributes.set(name, str);
    if (name === "id") this.id = str;
    if (name === "class") this.className = str;
    if (name === "href") this.href = str;
    if (name === "open") this.open = true;
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  hasAttribute(name) {
    if (name === "open") return this.open || this.attributes.has("open");
    return this.attributes.has(name);
  }

  removeAttribute(name) {
    this.attributes.delete(name);
    if (name === "open") this.open = false;
  }

  append(...nodes) {
    for (const node of nodes) {
      if (node.parentNode) node.remove();
      node.parentNode = this;
      this.childNodes.push(node);
    }
  }

  get children() {
    return this.childNodes;
  }

  replaceChildren(...nodes) {
    for (const child of this.childNodes) {
      child.parentNode = null;
    }
    this.childNodes = [];
    this.append(...nodes);
  }

  remove() {
    if (!this.parentNode) return;
    const index = this.parentNode.childNodes.indexOf(this);
    if (index >= 0) this.parentNode.childNodes.splice(index, 1);
    this.parentNode = null;
  }

  focus(options) {
    this.focusCalls.push(options ?? null);
  }

  getBoundingClientRect() {
    return { ...this._rect };
  }

  getContext(type, options) {
    if (typeof this._getContext === "function") {
      return this._getContext(type, options);
    }
    return null;
  }

  /** @param {string} selector */
  matches(selector) {
    const trimmed = selector.trim();
    if (trimmed === "details:not([open])") {
      return this.tagName === "DETAILS" && !this.open;
    }
    if (trimmed === "a[href]") {
      return (
        this.tagName === "A" &&
        (this.hasAttribute("href") || Boolean(this.href))
      );
    }
    if (trimmed.startsWith("#")) {
      return this.id === trimmed.slice(1);
    }
    if (trimmed.startsWith(".")) {
      return this.classList.contains(trimmed.slice(1));
    }
    if (/^[a-z0-9-]+$/i.test(trimmed)) {
      return this.tagName === trimmed.toUpperCase();
    }
    const dotIndex = trimmed.indexOf(".");
    if (dotIndex > 0) {
      const tag = trimmed.slice(0, dotIndex);
      const cls = trimmed.slice(dotIndex + 1);
      return this.tagName === tag.toUpperCase() && this.classList.contains(cls);
    }
    return false;
  }

  /** @param {string} selector */
  closest(selector) {
    /** @type {FakeElement | null} */
    let current = this;
    while (current) {
      if (current.matches(selector)) return current;
      current = current.parentNode;
    }
    return null;
  }

  /** @param {string} selector */
  querySelectorAll(selector) {
    const trimmed = selector.trim();
    if (trimmed.startsWith(":scope > ")) {
      const childSelector = trimmed.slice(":scope > ".length);
      return this.childNodes.filter((child) => child.matches(childSelector));
    }
    /** @type {FakeElement[]} */
    const found = [];
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.matches(trimmed)) found.push(child);
        walk(child);
      }
    };
    walk(this);
    return found;
  }

  /** @param {string} selector */
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

export class FakeMediaQueryList extends FakeEventTarget {
  /**
   * @param {string} media
   * @param {boolean} [matches]
   */
  constructor(media, matches = false) {
    super();
    this.media = media;
    this.matches = matches;
  }

  /** @param {boolean} next */
  setMatches(next) {
    this.matches = Boolean(next);
    this.dispatchEvent(new FakeEvent("change", { target: this }));
  }
}

export class FakeDocument extends FakeEventTarget {
  constructor() {
    super();
    this.documentElement = new FakeElement("html");
    this.body = new FakeElement("body");
    this.documentElement.append(this.body);
    this.title = "";
    this.hidden = false;
    this.styleSheets = [];
    this.startViewTransition = undefined;
  }

  createElement(tagName) {
    return new FakeElement(tagName);
  }

  getElementById(id) {
    return this.querySelector(`#${id}`);
  }

  querySelector(selector) {
    return this.documentElement.querySelector(selector);
  }

  querySelectorAll(selector) {
    return this.documentElement.querySelectorAll(selector);
  }
}

export function createBrowserEnv({
  url = "https://example.com/",
  reducedMotion = false,
  innerWidth = 1024,
  innerHeight = 768,
  devicePixelRatio = 1,
  mediaMatches = {},
  withIntersectionObserver = true,
} = {}) {
  const document = new FakeDocument();
  let currentUrl = new URL(url);
  let now = 0;

  let nextFrameId = 1;
  /** @type {Map<number, (time: number) => void>} */
  const frames = new Map();

  let nextTimerId = 1;
  /** @type {Map<number, { fn: Function, delay: number }>} */
  const timers = new Map();

  const mediaQueries = new Map();
  /** @type {string[]} */
  const matchMediaCalls = [];

  const getMediaQuery = (query) => {
    matchMediaCalls.push(query);
    if (!mediaQueries.has(query)) {
      const initial =
        query === "(prefers-reduced-motion: reduce)"
          ? reducedMotion
          : Boolean(mediaMatches[query]);
      mediaQueries.set(query, new FakeMediaQueryList(query, initial));
    }
    return mediaQueries.get(query);
  };

  const storageMap = new Map();
  const localStorage = {
    getItem: (key) => (storageMap.has(key) ? storageMap.get(key) : null),
    setItem: (key, value) => {
      storageMap.set(key, String(value));
    },
    removeItem: (key) => {
      storageMap.delete(key);
    },
  };

  const historyCalls = {
    pushState: [],
    replaceState: [],
  };
  const history = {
    state: null,
    pushState(state, title, nextUrl) {
      this.state = state;
      if (nextUrl) currentUrl = new URL(nextUrl, currentUrl.href);
      historyCalls.pushState.push({ state, title, url: nextUrl });
    },
    replaceState(state, title, nextUrl) {
      this.state = state;
      if (nextUrl) currentUrl = new URL(nextUrl, currentUrl.href);
      historyCalls.replaceState.push({ state, title, url: nextUrl });
    },
  };

  /** @type {string[]} */
  const assignedUrls = [];
  const location = {
    get href() {
      return currentUrl.href;
    },
    set href(value) {
      currentUrl = new URL(value, currentUrl.href);
    },
    get origin() {
      return currentUrl.origin;
    },
    get pathname() {
      return currentUrl.pathname;
    },
    get search() {
      return currentUrl.search;
    },
    get hash() {
      return currentUrl.hash;
    },
    assign(nextUrl) {
      assignedUrls.push(String(nextUrl));
    },
  };

  /** @type {Array<{ callback: Function, options: unknown, observed: FakeElement[], disconnected: boolean }>} */
  const observers = [];
  class FakeIntersectionObserver {
    constructor(callback, options) {
      this._record = {
        callback,
        options,
        observed: [],
        disconnected: false,
      };
      observers.push(this._record);
    }

    observe(target) {
      this._record.observed.push(target);
    }

    disconnect() {
      this._record.disconnected = true;
    }
  }

  /** @type {Array<[number, number]>} */
  const scrollCalls = [];

  const window = Object.assign(new FakeEventTarget(), {
    innerWidth,
    innerHeight,
    devicePixelRatio,
    scrollY: 0,
    history,
    location,
    localStorage,
    performance: {
      now: () => now,
    },
    scrollTo(x, y) {
      scrollCalls.push([x, y]);
      this.scrollY = y;
    },
    matchMedia: getMediaQuery,
    requestAnimationFrame(callback) {
      const id = nextFrameId++;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame(id) {
      frames.delete(id);
    },
    setTimeout(fn, delay = 0) {
      const id = nextTimerId++;
      timers.set(id, { fn, delay });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    ...(withIntersectionObserver
      ? { IntersectionObserver: FakeIntersectionObserver }
      : {}),
  });

  function setTime(ms) {
    now = ms;
  }

  function flushAnimationFrame(ms = now) {
    now = ms;
    const batch = [...frames.entries()];
    frames.clear();
    for (const [, callback] of batch) {
      callback(now);
    }
    return batch.length;
  }

  function flushTimers() {
    const batch = [...timers.entries()];
    timers.clear();
    for (const [, { fn }] of batch) {
      fn();
    }
    return batch.length;
  }

  return {
    document,
    window,
    history,
    historyCalls,
    location,
    assignedUrls,
    localStorage,
    storageMap,
    scrollCalls,
    matchMediaCalls,
    observers,
    Event: FakeEvent,
    Element: FakeElement,
    setTime,
    pendingAnimationFrames: () => frames.size,
    pendingTimers: () => timers.size,
    flushAnimationFrame,
    flushTimers,
    motionQuery: () => getMediaQuery("(prefers-reduced-motion: reduce)"),
  };
}
