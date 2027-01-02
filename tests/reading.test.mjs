// Reading the site: no JavaScript, no legacy routes, 404 and the sitemap
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DARK, THEME_STORAGE_KEY } from "../assets/theme-core.mjs";
import { createNavController } from "../assets/nav-controller.mjs";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import {
  FakeDocument,
  FakeElement,
  FakeEvent,
  createBrowserEnv,
} from "./support/dom.mjs";
import {
  SITE_HOST,
  articleSlugs,
  build,
  currentNavLinks,
  emittedRoutes,
  escapeRegExp,
  root,
  sharedSite,
  sitemapLocs,
  walk,
  withTempDir,
  writeProject,
} from "./support/site.mjs";

test("the pinned markdown parser renders CommonMark plus GFM tables and autolinks", (t) => {
  const content = withTempDir(t, "portfolio-parser-");
  const dist = withTempDir(t, "portfolio-parser-dist-");
  writeFileSync(
    join(content, "parser-fixture.md"),
    `---
year: 2026
status: shipped
category: software
---
# Parser fixture

| Tool | Pinned |
| ---- | ------ |
| cmark-gfm | yes |

https://example.com
`,
  );

  build(dist, { CONTENT_DIR: content });

  const page = readFileSync(
    join(dist, "projects", "parser-fixture", "index.html"),
    "utf8",
  );
  assert.match(page, /<table>/);
  assert.match(page, /href="https:\/\/example\.com"/);
});

function extractScripts(html) {
  const lower = html.toLowerCase();
  const scripts = [];
  let cursor = 0;

  while (cursor < html.length) {
    const start = lower.indexOf("<script", cursor);
    if (start === -1) break;
    const afterName = lower[start + 7];
    if (afterName && !/[\s/>]/.test(afterName)) {
      cursor = start + 7;
      continue;
    }
    const openEnd = html.indexOf(">", start + 7);
    if (openEnd === -1) break;

    let closeStart = lower.indexOf("</script", openEnd + 1);
    while (closeStart !== -1) {
      const afterClose = lower[closeStart + 8];
      if (!afterClose || /[\s/>]/.test(afterClose)) break;
      closeStart = lower.indexOf("</script", closeStart + 8);
    }
    if (closeStart === -1) break;

    const closeEnd = html.indexOf(">", closeStart + 8);
    if (closeEnd === -1) break;

    scripts.push([
      html.slice(start, closeEnd + 1),
      html.slice(start + 7, openEnd),
      html.slice(openEnd + 1, closeStart),
    ]);
    cursor = closeEnd + 1;
  }

  return scripts;
}

describe("built site", () => {
  let output;
  let htmlFiles;
  let siteCss;

  before(async () => {
    ({ output, htmlFiles, siteCss } = await sharedSite());
  });

  test("every page carries its content without JavaScript", () => {
    for (const file of htmlFiles) {
      const html = readFileSync(file, "utf8");
      assert.match(
        html,
        /<main\b/i,
        `${relative(root, file)} must carry its content in markup`,
      );

      const scripts = extractScripts(html);
      const inline = scripts.filter(
        ([, attributes]) => !/\bsrc=/.test(attributes),
      );
      assert.equal(
        inline.length,
        1,
        `${relative(root, file)} carries one inline boot script`,
      );
      assert.match(
        inline[0][2],
        new RegExp(
          `localStorage\\.getItem\\("${THEME_STORAGE_KEY}"\\) === "${DARK}"`,
        ),
        `${relative(root, file)} boots from the stored theme`,
      );
      assert.match(
        inline[0][2],
        new RegExp(`document\\.documentElement\\.dataset\\.theme = "${DARK}"`),
        `${relative(root, file)} boots into the dark token`,
      );
      assert.ok(
        html.indexOf(inline[0][0]) < html.indexOf('<link rel="stylesheet"'),
        `${relative(root, file)} applies the theme before its stylesheet`,
      );

      for (const [, attributes] of scripts.filter(([, value]) =>
        /\bsrc=/.test(value),
      )) {
        assert.match(
          attributes,
          /type="module"/,
          `${relative(root, file)} must not use a classic script`,
        );
        assert.match(
          attributes,
          /src="\/assets\/(sky|sky-levers|theme|nav)\.js"/,
          `${relative(root, file)} may only load the site's own modules`,
        );
      }
    }
  });

  test("every page offers a skip link to main content before the header", () => {
    for (const file of htmlFiles) {
      const html = readFileSync(file, "utf8");
      const skipLink = '<a class="skip-link" href="#main-content">';
      const header = '<header class="site-header">';

      assert.ok(
        html.includes(skipLink),
        `${relative(root, file)} includes a skip link to #main-content`,
      );
      assert.ok(
        html.includes(header),
        `${relative(root, file)} includes the site header`,
      );
      assert.ok(
        html.indexOf(skipLink) < html.indexOf(header),
        `${relative(root, file)} places the skip link before the site header`,
      );
      assert.match(
        html,
        /<main id="main-content" tabindex="-1">/,
        `${relative(root, file)} exposes a focusable #main-content landmark`,
      );
    }
  });

  test("the skip link reveals on keyboard focus and bypasses client-side navigation", () => {
    assert.match(
      siteCss,
      /\.skip-link:focus,\s*\.skip-link:focus-visible\s*\{[^}]*background:\s*var\(--ink\)[^}]*color:\s*var\(--paper\)/s,
      "the focused skip link uses high-contrast ink and paper tokens",
    );
    assert.match(
      siteCss,
      /\.site-header\s*\{[^}]*margin-top:\s*0/s,
      "the site header resets margin-top to counter the global sibling rule",
    );
    const print = siteCss.slice(siteCss.indexOf("@media print"));
    assert.match(
      print,
      /\.skip-link,[^{]*\{[^}]*display:\s*none/s,
      "print hides the skip link",
    );

    const { env, fetchCalls, controller } = setupNav({
      url: "https://example.com/about/",
    });
    const skipLink = new FakeElement("a", {
      className: "skip-link",
      href: "https://example.com/about/#main-content",
    });
    env.document.body.append(skipLink);

    const click = new FakeEvent("click", { target: skipLink });
    env.document.dispatchEvent(click);
    assert.equal(
      click.defaultPrevented,
      false,
      "clicking the skip link lets the browser jump and focus #main-content",
    );
    assert.equal(fetchCalls.length, 0, "the skip link does not trigger fetch");

    env.location.href = "https://example.com/about/#main-content";
    env.window.dispatchEvent(new FakeEvent("popstate"));
    assert.equal(
      fetchCalls.length,
      0,
      "popstate ignores hash-only history entries",
    );
    controller.destroy();
  });
  test("every page carries a persistent route announcer outside main", () => {
    for (const file of htmlFiles) {
      const html = readFileSync(file, "utf8");
      const rel = relative(root, file);
      const mainClose = html.indexOf("</main>");
      const announcerMatch = html.match(
        /<div\s+id="route-announcer"\s+class="sr-only"\s+role="status"\s+aria-live="polite"\s+aria-atomic="true"><\/div>/,
      );

      assert.ok(announcerMatch, `${rel} includes #route-announcer`);
      assert.ok(
        mainClose !== -1 && announcerMatch.index > mainClose,
        `${rel} places #route-announcer outside <main>`,
      );
    }
  });

  function setupNav({
    url = "https://example.com/",
    pages = {},
    fetchImpl = null,
  } = {}) {
    const env = createBrowserEnv({ url });
    const header = new FakeElement("header", { className: "site-header" });
    header.append(new FakeElement("a", { href: "/", textContent: "Home" }));
    const main = new FakeElement("main");
    main.append(new FakeElement("p", { textContent: "Initial" }));
    const announcer = new FakeElement("div", { id: "route-announcer" });
    env.document.body.append(header, main, announcer);
    env.document.title = "Home";

    const fetchCalls = [];
    const fetch =
      fetchImpl ??
      (async (targetUrl, options) => {
        fetchCalls.push({ url: targetUrl, options });
        const key = new URL(targetUrl, env.location.href).pathname;
        const entry = pages[key];
        if (!entry) {
          return { ok: false, status: 404, text: async () => "" };
        }
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify(entry),
        };
      });

    class FakeDOMParser {
      parseFromString(serialized) {
        const parsed = JSON.parse(serialized);
        const doc = new FakeDocument();
        doc.title = parsed.title ?? "";
        if (parsed.headerText !== undefined) {
          const nextHeader = new FakeElement("header", {
            className: "site-header",
          });
          nextHeader.append(
            new FakeElement("span", { textContent: parsed.headerText }),
          );
          doc.body.append(nextHeader);
        }
        if (parsed.mainText !== undefined || parsed.heading !== undefined) {
          const nextMain = new FakeElement("main");
          if (parsed.heading !== undefined) {
            nextMain.append(
              new FakeElement("h1", { textContent: parsed.heading }),
            );
          }
          if (parsed.mainText !== undefined) {
            nextMain.append(
              new FakeElement("p", { textContent: parsed.mainText }),
            );
          }
          doc.body.append(nextMain);
        }
        return doc;
      }
    }

    const controller = createNavController({
      document: env.document,
      window: env.window,
      history: env.history,
      location: env.location,
      fetch,
      DOMParser: FakeDOMParser,
      Event: env.Event,
      Element: env.Element,
      setTimeout: env.window.setTimeout,
      clearTimeout: env.window.clearTimeout,
      requestAnimationFrame: env.window.requestAnimationFrame,
      cancelAnimationFrame: env.window.cancelAnimationFrame,
    });

    return { env, header, main, announcer, fetchCalls, controller };
  }

  test("client-side navigation is a progressive enhancement", async () => {
    const home = readFileSync(join(output, "index.html"), "utf8");

    assert.match(
      home,
      /<script type="module" src="\/assets\/nav\.js"><\/script>/,
    );
    assert.match(
      home,
      /<script type="module" src="\/assets\/theme\.js"><\/script>/,
    );

    const { env, header, main, fetchCalls, controller } = setupNav({
      pages: {
        "/about/": {
          title: "About",
          headerText: "About header",
          mainText: "About body",
        },
      },
    });

    let themeSyncs = 0;
    env.document.addEventListener("theme-sync", () => {
      themeSyncs += 1;
    });

    await controller.navigate("https://example.com/about/");

    assert.equal(fetchCalls.length, 1);
    assert.equal(env.document.title, "About");
    assert.equal(main.childNodes[0].textContent, "About body");
    assert.equal(header.childNodes[0].textContent, "About header");
    assert.equal(themeSyncs, 1);
    assert.equal(main.getAttribute("tabindex"), "-1");
    assert.deepEqual(main.focusCalls, [{ preventScroll: true }]);
    assert.equal(env.historyCalls.pushState.length, 1);
    assert.equal(
      env.historyCalls.pushState[0].url,
      "https://example.com/about/",
    );

    // A failed fetch falls back to ordinary browser navigation.
    await controller.navigate("https://example.com/missing/");
    assert.deepEqual(env.assignedUrls, ["https://example.com/missing/"]);

    // An aborted request does not trigger location.assign.
    const aborted = setupNav({
      fetchImpl: async () => {
        const error = new Error("aborted");
        error.name = "AbortError";
        throw error;
      },
    });
    await aborted.controller.navigate("https://example.com/about/");
    assert.deepEqual(aborted.env.assignedUrls, []);
  });

  test("navigation remembers the scroll position Back should restore", async () => {
    const { env, controller } = setupNav({
      url: "https://example.com/",
      pages: {
        "/about/": { title: "About", mainText: "About body" },
        "/": { title: "Home", mainText: "Home body" },
      },
    });

    // Initial load saves the current scroll position.
    assert.equal(env.historyCalls.replaceState.length, 1);
    assert.deepEqual(env.history.state, { scrollY: 0 });

    // Scrolling debounces replaceState while preserving other state fields.
    env.history.state = { custom: "keep", scrollY: 0 };
    env.window.scrollY = 240;
    env.window.dispatchEvent(new FakeEvent("scroll"));
    assert.equal(env.pendingTimers(), 1);
    env.flushTimers();
    assert.deepEqual(env.history.state, { custom: "keep", scrollY: 240 });

    // Clicking a page link remembers scroll before navigating and resets to 0.
    const link = new FakeElement("a", { href: "https://example.com/about/" });
    env.document.body.append(link);
    env.window.scrollY = 360;
    const click = new FakeEvent("click", { target: link });
    env.document.dispatchEvent(click);
    assert.equal(click.defaultPrevented, true);
    assert.deepEqual(
      env.historyCalls.replaceState[env.historyCalls.replaceState.length - 1]
        .state,
      { custom: "keep", scrollY: 360 },
    );

    // Wait for the microtask chain of navigate() to complete.
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(env.scrollCalls[env.scrollCalls.length - 1], [0, 0]);

    // popstate restores the saved offset without pushing a new history entry.
    const pushCount = env.historyCalls.pushState.length;
    env.location.href = "https://example.com/";
    env.window.dispatchEvent(
      new FakeEvent("popstate", { state: { scrollY: 360 } }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(env.historyCalls.pushState.length, pushCount);
    assert.deepEqual(env.scrollCalls[env.scrollCalls.length - 1], [0, 360]);

    // Print opens closed <details> and restores them afterwards.
    const closedDetails = new FakeElement("details", { open: false });
    const openDetails = new FakeElement("details", { open: true });
    env.document.body.append(closedDetails, openDetails);
    env.window.dispatchEvent(new FakeEvent("beforeprint"));
    assert.equal(closedDetails.open, true);
    assert.equal(openDetails.open, true);
    env.window.dispatchEvent(new FakeEvent("afterprint"));
    assert.equal(closedDetails.open, false);
    assert.equal(openDetails.open, true);

    controller.destroy();
  });

  test("same-page hash links keep browser navigation while identical URLs are no-ops", () => {
    const { env, fetchCalls } = setupNav({
      url: "https://example.com/about/",
    });

    // Clicking the exact current URL without a hash change is a no-op.
    const sameUrl = new FakeElement("a", {
      href: "https://example.com/about/",
    });
    env.document.body.append(sameUrl);
    const sameUrlClick = new FakeEvent("click", { target: sameUrl });
    env.document.dispatchEvent(sameUrlClick);
    assert.equal(
      sameUrlClick.defaultPrevented,
      true,
      "clicking the exact current URL prevents reload",
    );
    assert.equal(fetchCalls.length, 0, "the current URL is not refetched");

    // Clicking a same-page #hash link preserves default browser navigation.
    const hashLink = new FakeElement("a", {
      href: "https://example.com/about/#bio",
    });
    env.document.body.append(hashLink);
    const hashClick = new FakeEvent("click", { target: hashLink });
    env.document.dispatchEvent(hashClick);
    assert.equal(
      hashClick.defaultPrevented,
      false,
      "same-page fragment links let the browser handle anchor navigation",
    );
    assert.equal(fetchCalls.length, 0, "same-page fragment links do not fetch");

    // Clicking the exact same #hash already in the URL is a no-op.
    env.location.href = "https://example.com/about/#bio";
    const sameHashClick = new FakeEvent("click", { target: hashLink });
    env.document.dispatchEvent(sameHashClick);
    assert.equal(
      sameHashClick.defaultPrevented,
      true,
      "clicking the identical URL and hash is a no-op",
    );
    assert.equal(fetchCalls.length, 0);
  });

  test("navigation announces route changes and moves focus to the destination heading", async () => {
    const { env, main, announcer, controller } = setupNav({
      pages: {
        "/about/": {
          title: "About — Site",
          heading: "About Jenny",
          mainText: "About body",
        },
        "/now/": {
          title: "Now — Site",
          mainText: "No heading here",
        },
      },
    });

    announcer.textContent = "Stale";
    await controller.navigate("https://example.com/about/");

    // Focus lands on the swapped-in h1, not on <main>.
    const heading = main.querySelector("h1");
    assert.ok(heading, "swapped-in page carries an h1");
    assert.equal(heading.getAttribute("tabindex"), "-1");
    assert.deepEqual(heading.focusCalls, [{ preventScroll: true }]);
    assert.deepEqual(main.focusCalls, []);

    // The route announcer clears synchronously and publishes on the next frame.
    assert.equal(announcer.textContent, "");
    assert.equal(env.pendingAnimationFrames(), 1);
    env.flushAnimationFrame();
    assert.equal(announcer.textContent, "About Jenny");

    // Without an h1, focus falls back to <main> and the title is announced.
    await controller.navigate("https://example.com/now/");
    assert.equal(main.getAttribute("tabindex"), "-1");
    assert.deepEqual(main.focusCalls, [{ preventScroll: true }]);
    assert.equal(announcer.textContent, "");
    env.flushAnimationFrame();
    assert.equal(announcer.textContent, "Now — Site");

    // Rapid consecutive navigations cancel any pending announcement frame.
    await controller.navigate("https://example.com/about/");
    assert.equal(env.pendingAnimationFrames(), 1);
    await controller.navigate("https://example.com/now/");
    assert.equal(env.pendingAnimationFrames(), 1);
    env.flushAnimationFrame();
    assert.equal(announcer.textContent, "Now — Site");

    controller.destroy();

    assert.match(
      siteCss,
      /\.sr-only\s*\{[^}]*margin:\s*0;/s,
      "site.css defines .sr-only with margin: 0",
    );
    assert.match(
      siteCss,
      /main\[tabindex="-1"\]:focus,\s*\nmain h1\[tabindex="-1"\]:focus\s*\{[^}]*outline:\s*none;/s,
      "site.css suppresses focus outline on programmatic main and h1 focus",
    );
    assert.match(
      siteCss,
      /:focus-visible\s*\{[^}]*outline:/s,
      "site.css keeps :focus-visible intact for interactive controls",
    );
  });

  test("visited links carry no treatment of their own", () => {
    assert.doesNotMatch(
      siteCss,
      /(^|\n)\s*a:visited\s*\{/m,
      "no rule paints over the component colours",
    );
  });

  test("no page header offers a legacy link", () => {
    const legacyPath = /\/resume/;
    for (const file of htmlFiles) {
      const header =
        readFileSync(file, "utf8").match(
          /<header class="site-header"[\s\S]*?<\/header>/,
        )?.[0] ?? "";
      assert.doesNotMatch(
        header,
        legacyPath,
        `${relative(root, file)} header has no legacy link`,
      );
    }
  });

  test("the build emits no legacy route or export and nothing references one", () => {
    for (const path of [
      join(output, "resume", "index.html"),
      join(output, "resume.md"),
      join(output, "resume.pdf"),
      join(output, "resume-print.html"),
      join(output, "resume-print.css"),
      join(output, "assets", "resume-selector.js"),
      join(output, "assets", "resume-selector-core.mjs"),
    ]) {
      assert.equal(
        existsSync(path),
        false,
        `${relative(output, path)} is not emitted`,
      );
    }

    const legacyPath = /\/resume(?:\/|\.md|\.pdf)/;
    for (const file of htmlFiles) {
      assert.doesNotMatch(
        readFileSync(file, "utf8"),
        legacyPath,
        `${relative(root, file)} references the deleted route`,
      );
    }
  });

  test("/404 says what happened, and the site header is the way back", () => {
    const page = readFileSync(join(output, "404", "index.html"), "utf8");

    assert.equal(
      (page.match(/<h1\b/g) ?? []).length,
      1,
      "/404 has one heading",
    );
    assert.match(page, /does not exist/i);

    // The page itself carries no second list of routes: the header above it is
    // the way back, and it is on every page, including this one.
    for (const route of ["/", "/work/projects/", "/about/", "/now/"]) {
      assert.match(
        page,
        new RegExp(
          `<header class="site-header">[\\s\\S]*<a href="${escapeRegExp(route)}"`,
        ),
        `/404 keeps the header link to ${route}`,
      );
    }
    assert.deepEqual(
      currentNavLinks(page),
      [],
      "/404 is not the current section of any header link",
    );
    assert.doesNotMatch(
      page,
      /class="links"/,
      "/404 carries no second list of routes",
    );
    assert.doesNotMatch(
      page,
      /href="\/404\/?(?:"|\/)/,
      "/404 must not link to itself",
    );
    assert.doesNotMatch(page, /\/resume/, "the 404 offers no legacy link");
  });

  test("the root 404.html is the same page as /404", () => {
    const route = readFileSync(join(output, "404", "index.html"), "utf8");
    const fallback = readFileSync(join(output, "404.html"), "utf8");

    assert.equal(
      fallback,
      route,
      "GitHub Pages' fallback carries the same page",
    );
  });

  test("sitemap.xml lists exactly the routes the build emitted", () => {
    const locs = sitemapLocs(output);
    const expected = emittedRoutes(output).map(
      (route) => `${SITE_HOST}${route}`,
    );

    assert.deepEqual([...locs].sort(), [...expected].sort());
    assert.equal(locs[0], `${SITE_HOST}/`, "the root route comes first");
    assert.deepEqual(
      locs.slice(1),
      [...locs.slice(1)].sort(),
      "the rest are sorted",
    );
    assert.equal(new Set(locs).size, locs.length, "no loc is repeated");
    assert.equal(
      locs.some((loc) => loc.endsWith("/404") || loc.endsWith("/404/")),
      false,
    );
    assert.equal(
      locs.includes(`${SITE_HOST}/work/career/`),
      true,
      "/work/career/ is listed in the sitemap",
    );
  });

  test("the sitemap uses absolute same-site URLs and omits articles and deleted routes", () => {
    const locs = sitemapLocs(output);

    for (const loc of locs) {
      assert.ok(
        loc.startsWith(`${SITE_HOST}/`),
        `${loc} is absolute on the site host`,
      );
    }
    for (const slug of articleSlugs()) {
      assert.equal(
        locs.some((loc) => loc.startsWith(`${SITE_HOST}/projects/${slug}/`)),
        false,
        `${slug} is an article with no page and must not be in the sitemap`,
      );
    }
    assert.equal(
      locs.some((loc) => loc.includes("/resume")),
      false,
      "no legacy route is in the sitemap",
    );
  });

  test("robots.txt points at the absolute sitemap", () => {
    const robots = readFileSync(join(output, "robots.txt"), "utf8");

    assert.match(robots, /^User-agent: \*$/m);
    assert.match(
      robots,
      new RegExp(`^Sitemap: ${escapeRegExp(SITE_HOST)}/sitemap\\.xml$`, "m"),
    );
  });
});

test("every emitted page is a route in the table, including the 404", (t) => {
  const content = withTempDir(t, "portfolio-drift-");
  const dist = withTempDir(t, "portfolio-drift-dist-");
  writeProject(
    content,
    "routed",
    "year: 2026\nstatus: shipped\ncategory: software",
  );
  build(dist, { CONTENT_DIR: content });

  // The build's staging directory is temporary, so read the same route table
  // from sidecars staged separately, then compare it with the emitted pages.
  const meta = withTempDir(t, "portfolio-drift-meta-");
  const staging = withTempDir(t, "portfolio-drift-staging-");
  execFileSync(
    join(root, "scripts", "stage.sh"),
    [content, staging, meta, root],
    {
      cwd: root,
      env: { ...process.env, VOCABULARY_DIR: join(root, "vocabulary") },
      encoding: "utf8",
    },
  );

  const rows = execFileSync(
    "bash",
    [
      "-c",
      'source "$1"\nroute_records address indexable',
      "routes-test",
      join(root, "scripts", "routes.sh"),
    ],
    {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, META_DIR: meta, DIST: dist, SITE_ROOT: root },
    },
  );
  const table = rows
    .trim()
    .split("\n")
    .map((line) => line.split("\u001f")[0])
    .sort();

  const emitted = walk(dist)
    .filter((file) => file.endsWith("index.html"))
    .map((file) => {
      const rel = relative(dist, file);
      return rel === "index.html"
        ? "/"
        : `/${rel.slice(0, -"index.html".length)}`;
    })
    .sort();

  assert.deepEqual(
    emitted,
    table,
    "the table and the emitted pages name the same addresses",
  );
});
