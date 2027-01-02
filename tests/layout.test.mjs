// The header and footer stack their palette strip and motion toggle when the
// text and strip cannot share one line.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FakeDocument, FakeElement, FakeEvent } from "./support/dom.mjs";
import { createLayoutController } from "../assets/layout-controller.mjs";
import { root } from "./support/site.mjs";

function rect(width) {
  return {
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: width,
    bottom: 20,
    width,
    height: 20,
  };
}

function makeRegion(tagName, className) {
  const region = new FakeElement(tagName, { className });
  region._rect = rect(600);
  return region;
}

function makeStrip(squareWidth = 20) {
  const strip = new FakeElement("button", { className: "palette-strip" });
  for (let index = 0; index < 7; index += 1) {
    const square = new FakeElement("span");
    square._rect = rect(squareWidth);
    strip.append(square);
  }
  return strip;
}

function makeToggle() {
  const toggle = new FakeElement("button", { className: "sky-toggle" });
  toggle._rect = rect(24);
  return toggle;
}

function makeNav() {
  const nav = new FakeElement("nav");
  for (let index = 0; index < 4; index += 1) {
    const link = new FakeElement("a");
    link._rect = rect(40);
    nav.append(link);
  }
  return nav;
}

function makeHeader(regionWidth = 600) {
  const header = makeRegion("header", "site-header");
  header._rect = rect(regionWidth);
  header.append(makeNav(), makeToggle(), makeStrip());
  return header;
}

function makeFooter(regionWidth = 600) {
  const footer = makeRegion("footer", "site-footer");
  footer._rect = rect(regionWidth);
  const email = new FakeElement("a");
  email._rect = rect(100);
  const separator = new FakeElement("span", { className: "site-separator" });
  separator._rect = rect(10);
  const location = new FakeElement("span", { className: "site-location" });
  location._rect = rect(80);
  footer.append(email, separator, location, makeStrip(), makeToggle());
  return footer;
}

function mount({ header, footer, narrow = false } = {}) {
  const document = new FakeDocument();
  const headerEl = header ?? makeHeader();
  const footerEl = footer ?? makeFooter();
  document.body.append(headerEl, footerEl);

  const observers = [];
  class FakeResizeObserver {
    constructor(callback) {
      this.callback = callback;
      this.observed = [];
      this.disconnected = false;
      observers.push(this);
    }
    observe(target) {
      this.observed.push(target);
    }
    unobserve() {}
    disconnect() {
      this.disconnected = true;
    }
  }

  const media = {
    matches: narrow,
    listeners: [],
    addEventListener(type, fn) {
      if (type === "change") this.listeners.push(fn);
    },
    removeEventListener(type, fn) {
      this.listeners = this.listeners.filter((listener) => listener !== fn);
    },
    setMatches(next) {
      this.matches = next;
      for (const listener of this.listeners) {
        listener(new FakeEvent("change", { target: this }));
      }
    },
  };

  const window = {
    ResizeObserver: FakeResizeObserver,
    matchMedia: () => media,
    addEventListener() {},
    removeEventListener() {},
  };

  const getComputedStyle = () => ({
    fontSize: "16px",
    columnGap: "16px",
  });

  const controller = createLayoutController({
    document,
    window,
    ResizeObserver: FakeResizeObserver,
    getComputedStyle,
  });

  return {
    document,
    header: headerEl,
    footer: footerEl,
    observers,
    media,
    controller,
    resize() {
      for (const observer of observers) {
        observer.callback();
      }
    },
  };
}

test("wide header and footer stay single-line and do not mark data-stacked", () => {
  const env = mount();
  assert.equal(env.header.hasAttribute("data-stacked"), false);
  assert.equal(env.footer.hasAttribute("data-stacked"), false);
  env.controller.destroy();
});

test("header and footer each mark data-stacked independently when text will not fit", () => {
  const header = makeHeader(300);
  const footer = makeFooter();
  const env = mount({ header, footer });
  assert.equal(env.header.hasAttribute("data-stacked"), true);
  assert.equal(env.footer.hasAttribute("data-stacked"), false);
  env.controller.destroy();

  const second = mount({ header: makeHeader(), footer: makeFooter(300) });
  assert.equal(second.header.hasAttribute("data-stacked"), false);
  assert.equal(second.footer.hasAttribute("data-stacked"), true);
  second.controller.destroy();
});

test("the narrow breakpoint layout marks both regions stacked", () => {
  const env = mount({ narrow: true });
  assert.equal(env.header.hasAttribute("data-stacked"), true);
  assert.equal(env.footer.hasAttribute("data-stacked"), true);
  env.media.setMatches(false);
  assert.equal(env.header.hasAttribute("data-stacked"), false);
  assert.equal(env.footer.hasAttribute("data-stacked"), false);
  env.controller.destroy();
});

test("a resize flips only the region whose width crossed the threshold", () => {
  const env = mount();
  env.header._rect = rect(300);
  env.resize();
  assert.equal(env.header.hasAttribute("data-stacked"), true);
  assert.equal(env.footer.hasAttribute("data-stacked"), false);
  env.header._rect = rect(700);
  env.resize();
  assert.equal(env.header.hasAttribute("data-stacked"), false);
  env.controller.destroy();
});

test("a client-side navigation header swap is re-observed", () => {
  const env = mount({ narrow: false });
  env.header.replaceChildren(makeNav(), makeToggle(), makeStrip());
  env.header._rect = rect(300);
  env.document.dispatchEvent(new FakeEvent("sky-sync"));
  assert.equal(env.header.hasAttribute("data-stacked"), true);
  env.controller.destroy();
});

test("the navigation entry point boots the layout controller too", () => {
  const entry = readFileSync(join(root, "assets", "nav.js"), "utf8");
  assert.match(
    entry,
    /createLayoutController\(\{\s*document,\s*window\s*\}\)/s,
  );
});

test("stacked regions move the toggle between the text and palette band, centered on both axes", () => {
  const css = readFileSync(join(root, "assets", "site.css"), "utf8");
  assert.match(
    css,
    /\.site-header\[data-stacked\]\s*\{[^}]*flex-direction:\s*column[^}]*gap:\s*0[^}]*padding-right:\s*0/s,
    "stacked header clears the strip's reserved gutter and spaces with margins",
  );
  assert.match(
    css,
    /\.site-footer\[data-stacked\]\s*\{[^}]*padding-left:\s*0/s,
    "stacked footer clears the strip's reserved gutter",
  );
  assert.match(
    css,
    /\.site-header\[data-stacked\] \.palette-strip,\s*\n\.site-footer\[data-stacked\] \.palette-strip\s*\{[^}]*position:\s*relative[^}]*inset:\s*auto[^}]*justify-content:\s*space-between/s,
    "stacked strips become full-width bands",
  );
  assert.match(
    css,
    /\.site-header\[data-stacked\] \.palette-strip\s*\{[^}]*margin-top:\s*0/s,
    "header strip drops its old margin so the toggle's margins are symmetric",
  );
  assert.match(
    css,
    /\.site-footer\[data-stacked\] \.palette-strip\s*\{[^}]*order:\s*-2[^}]*margin-bottom:\s*0/s,
    "footer strip moves above the toggle",
  );
  assert.match(
    css,
    /\.site-header\[data-stacked\] \.sky-toggle,\s*\n\.site-footer\[data-stacked\] \.sky-toggle\s*\{[^}]*position:\s*relative[^}]*inset:\s*auto[^}]*margin-block:\s*calc\(var\(--line-height\) \/ 2\)/s,
    "the toggle sits between text and strip with equal vertical breathing room",
  );
  assert.match(
    css,
    /\.site-header\[data-stacked\] \.sky-toggle\s*\{[^}]*align-self:\s*center/s,
    "header toggle is centered horizontally",
  );
  assert.match(
    css,
    /\.site-footer\[data-stacked\] \.sky-toggle\s*\{[^}]*order:\s*-1[^}]*flex:\s*0 0 100%[^}]*margin-left:\s*0/s,
    "footer toggle takes its own centered row between the strip and the text",
  );
});

test("a footer whose stacked toggle spans the row still unstacks when widened", () => {
  const footer = makeFooter(300);
  const env = mount({ footer });
  assert.equal(env.footer.hasAttribute("data-stacked"), true);
  // Once stacked, CSS makes the footer toggle full-width; that must not feed
  // back into the measurement and trap the footer stacked forever.
  env.footer.querySelector(".sky-toggle")._rect = rect(300);
  env.footer._rect = rect(700);
  env.resize();
  assert.equal(env.footer.hasAttribute("data-stacked"), false);
  env.controller.destroy();
});
