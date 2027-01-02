// The header and footer stack their palette strip and motion toggle when the
// text and strip cannot share one line.
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FakeElement, FakeEvent, createBrowserEnv } from "./support/dom.mjs";
import {
  NARROW_QUERY,
  TOGGLE_MIN_WIDTH,
  createLayoutController,
} from "../assets/layout-controller.mjs";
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

function makeToggleRow() {
  const row = new FakeElement("span", { className: "sky-toggle-row" });
  for (let index = 0; index < 6; index += 1) {
    const toggle = new FakeElement("button", { className: "sky-toggle" });
    toggle._rect = rect(24);
    row.append(toggle);
  }
  return row;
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
  header.append(makeNav(), makeToggleRow(), makeStrip());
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
  footer.append(email, separator, location, makeStrip(), makeToggleRow());
  return footer;
}

function mount({ header, footer, narrow = false } = {}) {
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

  const env = createBrowserEnv({
    mediaMatches: { [NARROW_QUERY]: narrow },
    withIntersectionObserver: false,
  });
  const headerEl = header ?? makeHeader();
  const footerEl = footer ?? makeFooter();
  env.document.body.append(headerEl, footerEl);

  const getComputedStyle = () => ({
    fontSize: "16px",
    columnGap: "16px",
  });

  const controller = createLayoutController({
    document: env.document,
    window: env.window,
    ResizeObserver: FakeResizeObserver,
    getComputedStyle,
  });

  return {
    document: env.document,
    header: headerEl,
    footer: footerEl,
    observers,
    media: env.window.matchMedia(NARROW_QUERY),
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
  env.header.replaceChildren(makeNav(), makeToggleRow(), makeStrip());
  env.header._rect = rect(300);
  env.document.dispatchEvent(new FakeEvent("sky-sync"));
  assert.equal(env.header.hasAttribute("data-stacked"), true);
  env.controller.destroy();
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

test("the navigation entry point boots the layout controller too", () => {
  const entry = readFileSync(join(root, "assets", "nav.js"), "utf8");
  assert.match(
    entry,
    /createLayoutController\(\{\s*document,\s*window\s*\}\)/s,
  );
});

test("the shell renders six toggles with one accessible control per region", () => {
  const out = execFileSync(
    "/bin/bash",
    ["-c", 'source "$1"; sky_toggle', "_", join(root, "layouts", "shell.sh")],
    {
      env: {
        ...process.env,
        SITE_ROOT: root,
        IDENTITY_FILE: join(root, "tests", "fixtures", "site", "identity.sh"),
      },
      encoding: "utf8",
    },
  );
  assert.match(out, /^<span class="sky-toggle-row">/);
  assert.equal((out.match(/class="sky-toggle"/g) ?? []).length, 6);
  assert.equal(
    (out.match(/aria-hidden="true" tabindex="-1"/g) ?? []).length,
    5,
  );
  assert.match(out, /<\/span>$/);
});

function normalize(text) {
  return text.replace(/\s+/g, " ").trim();
}

function declarations(body) {
  const result = {};
  const cleaned = body.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const part of cleaned.split(";")) {
    const index = part.indexOf(":");
    if (index < 0) continue;
    result[part.slice(0, index).trim()] = normalize(part.slice(index + 1));
  }
  return result;
}

function findRule(css, selector) {
  const target = normalize(selector);
  const source = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const match of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (normalize(match[1]) === target) return declarations(match[2]);
  }
  throw new Error(`missing CSS rule: ${target}`);
}

test("the layout constants match the stylesheet", () => {
  const css = readFileSync(join(root, "assets", "site.css"), "utf8");
  const breakpoints = [
    ...css.matchAll(/@media screen and \(max-width: (\d+px)\)/g),
  ].map((match) => `(max-width: ${match[1]})`);
  assert.ok(
    breakpoints.includes(NARROW_QUERY),
    `stylesheet declares the controller's narrow breakpoint ${NARROW_QUERY}`,
  );
  assert.equal(
    findRule(css, ".sky-toggle")["min-width"],
    `${TOGGLE_MIN_WIDTH}px`,
  );
});

test("stacked regions show all six toggles in a centered row between text and palette", () => {
  const css = readFileSync(join(root, "assets", "site.css"), "utf8");

  const extraDesktop = findRule(
    css,
    ".sky-toggle-row > .sky-toggle + .sky-toggle",
  );
  assert.equal(
    extraDesktop.display,
    "none",
    "desktop shows only the first toggle",
  );

  const header = findRule(css, ".site-header[data-stacked]");
  assert.equal(header["flex-direction"], "column");
  assert.equal(header.gap, "0");
  assert.equal(header["padding-right"], "0");

  const footer = findRule(css, ".site-footer[data-stacked]");
  assert.equal(footer["row-gap"], "0");
  assert.equal(footer["padding-left"], "0");

  const strips = findRule(
    css,
    ".site-header[data-stacked] .palette-strip, .site-footer[data-stacked] .palette-strip",
  );
  assert.equal(strips.position, "relative");
  assert.equal(strips.inset, "auto");
  assert.equal(strips["justify-content"], "space-between");

  const headerStrip = findRule(
    css,
    ".site-header[data-stacked] .palette-strip",
  );
  assert.equal(headerStrip["margin-top"], "0");

  const footerStrip = findRule(
    css,
    ".site-footer[data-stacked] .palette-strip",
  );
  assert.equal(footerStrip.order, "-2");
  assert.equal(footerStrip["margin-bottom"], "0");

  const rows = findRule(
    css,
    ".site-header[data-stacked] .sky-toggle-row, .site-footer[data-stacked] .sky-toggle-row",
  );
  assert.equal(rows.display, "flex");
  assert.equal(rows["justify-content"], "space-between");
  assert.equal(rows["margin-block"], "calc(var(--line-height) / 6)");

  const footerRow = findRule(css, ".site-footer[data-stacked] .sky-toggle-row");
  assert.equal(footerRow.order, "-1");
  assert.equal(footerRow.flex, "0 0 100%");
  assert.equal(
    footerRow["margin-bottom"],
    "calc(var(--line-height) / 6 - 3px)",
  );

  const toggles = findRule(
    css,
    ".site-header[data-stacked] .sky-toggle-row .sky-toggle:not([hidden]), .site-footer[data-stacked] .sky-toggle-row .sky-toggle:not([hidden])",
  );
  assert.equal(toggles.position, "relative");
  assert.equal(toggles.inset, "auto");
  assert.equal(toggles.display, "inline-flex");
  assert.equal(toggles["align-self"], "center");
});
