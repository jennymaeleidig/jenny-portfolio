// Reading the site: no JavaScript, no legacy routes, 404 and the sitemap
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { DARK, THEME_STORAGE_KEY } from "../assets/theme-core.mjs";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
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
  writeProject,
} from "./support/site.mjs";

test("the pinned markdown parser renders CommonMark plus GFM tables and autolinks", () => {
  const content = mkdtempSync(join(tmpdir(), "portfolio-parser-"));
  const dist = mkdtempSync(join(tmpdir(), "portfolio-parser-dist-"));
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

  test("client-side navigation is a progressive enhancement", () => {
    const home = readFileSync(join(output, "index.html"), "utf8");
    const nav = readFileSync(join(output, "assets", "nav.js"), "utf8");

    assert.match(
      home,
      /<script type="module" src="\/assets\/nav\.js"><\/script>/,
    );
    assert.match(
      home,
      /<script type="module" src="\/assets\/theme\.js"><\/script>/,
    );
    assert.match(nav, /history\.pushState/);
    assert.match(nav, /location\.assign\(url\)/);
  });

  test("navigation remembers the scroll position Back should restore", () => {
    const nav = readFileSync(join(output, "assets", "nav.js"), "utf8");

    assert.match(
      nav,
      /window\.addEventListener\(\s*"scroll",[\s\S]*?setTimeout\(rememberScroll, 100\)/,
      "scrolling remembers the current entry",
    );
    assert.match(
      nav,
      /history\.replaceState\(\{ \.\.\.history\.state, scrollY: window\.scrollY \}, ""\)/,
      "the remembered state keeps the entry's other fields",
    );
    assert.match(
      nav,
      /rememberScroll\(\);\s*navigate\(link\.href\);/,
      "a click saves the page being left",
    );
    assert.match(
      nav,
      /event\.state\?\.scrollY \?\? 0/,
      "popstate reads the target entry's offset",
    );
    assert.match(nav, /window\.scrollTo\(0, scrollY\)/);
  });

  test("the link to the page already on screen is a no-op, not a reload", () => {
    const nav = readFileSync(join(output, "assets", "nav.js"), "utf8");

    assert.match(
      nav,
      /url\.pathname === location\.pathname && url\.search === location\.search\)\s*return;/,
      "the click handler stops before navigating to the current URL",
    );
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

    const nav = readFileSync(join(output, "assets", "nav.js"), "utf8");
    const isPageLink = nav.slice(
      nav.indexOf("function isPageLink"),
      nav.indexOf("function focusMain"),
    );
    assert.match(
      isPageLink,
      /url\.hash\s*&&\s*url\.pathname === location\.pathname\s*&&\s*url\.search === location\.search/,
      "isPageLink lets same-page fragment jumps use native browser behaviour",
    );
    assert.match(
      nav,
      /window\.addEventListener\("popstate"[\s\S]*?if \(nextRoute === activeRoute\) return;/,
      "popstate ignores hash-only history entries",
    );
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

  test("navigation announces route changes and moves focus to the destination heading", () => {
    const nav = readFileSync(join(output, "assets", "nav.js"), "utf8");

    assert.match(
      nav,
      /document\.getElementById\("route-announcer"\)/,
      "nav.js queries #route-announcer",
    );
    assert.match(
      nav,
      /announcer\.textContent = ""[\s\S]*?requestAnimationFrame\([\s\S]*?announcer\.textContent = text/,
      "nav.js clears and updates #route-announcer via requestAnimationFrame",
    );
    assert.match(
      nav,
      /sheet\.querySelector\("h1"\)[\s\S]*?setAttribute\("tabindex", "-1"\)[\s\S]*?focus\(\{ preventScroll: true \}\)/,
      "focusMain moves programmatic focus to h1 with a fallback to main",
    );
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

test("every emitted page is a route in the table, including the 404", () => {
  const content = mkdtempSync(join(tmpdir(), "portfolio-drift-"));
  const dist = mkdtempSync(join(tmpdir(), "portfolio-drift-dist-"));
  writeProject(
    content,
    "routed",
    "year: 2026\nstatus: shipped\ncategory: software",
  );
  build(dist, { CONTENT_DIR: content });

  // The build's staging directory is temporary, so read the same route table
  // from sidecars staged separately, then compare it with the emitted pages.
  const meta = mkdtempSync(join(tmpdir(), "portfolio-drift-meta-"));
  const staging = mkdtempSync(join(tmpdir(), "portfolio-drift-staging-"));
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
