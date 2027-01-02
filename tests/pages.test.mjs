// Project pages: one markdown file becomes one page
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import {
  build,
  escapeRegExp,
  root,
  sharedSite,
  sitemapLocs,
  SITE_HOST,
  SITE_NAME,
  writeProject,
} from "./support/site.mjs";

test("the build emits a project page at its route", () => {
  const content = mkdtempSync(join(tmpdir(), "portfolio-routed-"));
  const dist = mkdtempSync(join(tmpdir(), "portfolio-routed-dist-"));
  writeProject(
    content,
    "routed-project",
    `year: 2026
status: shipped
category: software
featured: true`,
  );

  build(dist, { CONTENT_DIR: content });

  const home = join(dist, "index.html");
  const project = join(dist, "projects", "routed-project", "index.html");

  assert.equal(statSync(home).isFile(), true, "the front page is emitted");
  assert.equal(statSync(project).isFile(), true, "the project page is emitted");

  assert.match(readFileSync(home, "utf8"), /routed-project/);
  assert.match(readFileSync(project, "utf8"), /<h1>routed-project<\/h1>/);
});

test("markdown is rendered without its frontmatter", () => {
  const content = mkdtempSync(join(tmpdir(), "portfolio-body-"));
  const dist = mkdtempSync(join(tmpdir(), "portfolio-body-dist-"));
  writeProject(
    content,
    "with-frontmatter",
    `year: 2026
status: shipped
category: software`,
    "# With Frontmatter\n\nThe body is rendered on its own.\n",
  );

  build(dist, { CONTENT_DIR: content });

  const page = readFileSync(
    join(dist, "projects", "with-frontmatter", "index.html"),
    "utf8",
  );

  assert.match(page, /<p>The body is rendered on its own\.<\/p>/);
  assert.doesNotMatch(page, /^---$/m);
  assert.doesNotMatch(page, /^category:/m);
});

test("a project page renders its title, year, status, links and prose from one file", () => {
  const content = mkdtempSync(join(tmpdir(), "portfolio-fields-"));
  const dist = mkdtempSync(join(tmpdir(), "portfolio-fields-dist-"));
  writeProject(
    content,
    "all-fields",
    `year: 2026
status: study
category: games
links:
  - title: 'Itch.io'
    url: 'https://example.com/itch'
  - title: 'Repo'
    url: 'https://example.com/repo'`,
    "# All Fields\n\nProse from the same file.\n",
  );

  build(dist, { CONTENT_DIR: content });

  const page = readFileSync(
    join(dist, "projects", "all-fields", "index.html"),
    "utf8",
  );

  assert.match(page, /<h1>All Fields<\/h1>/);
  assert.match(
    page,
    /<p class="meta">Games &middot; 2026 &middot; <span class="status">study<\/span><\/p>/,
  );
  assert.match(page, /href="https:\/\/example\.com\/itch"/);
  assert.match(page, /href="https:\/\/example\.com\/repo"/);
  assert.match(page, /Prose from the same file\./);
});

test("a project page resolves custom and HTML-escaped category labels from vocabulary", () => {
  const content = mkdtempSync(join(tmpdir(), "portfolio-cat-label-"));
  const vocab = mkdtempSync(join(tmpdir(), "portfolio-cat-vocab-"));
  const dist = mkdtempSync(join(tmpdir(), "portfolio-cat-label-dist-"));

  writeFileSync(
    join(vocab, "categories"),
    'field-notes=Field Notes\nlab=R&D <Lab> "One"\n',
  );
  writeFileSync(join(vocab, "statuses"), "shipped=shipped\n");
  writeFileSync(
    join(vocab, "career-sections"),
    "experience=Experience\nvolunteering=Volunteering\neducation=Education\nskills=Skills\n",
  );

  writeProject(
    content,
    "custom-label",
    `year: 2026
status: shipped
category: field-notes`,
    "# Custom Label\n\nUses a custom category label.\n",
  );
  writeProject(
    content,
    "escaped-label",
    `year: 2026
status: shipped
category: lab`,
    "# Escaped Label\n\nUses a category label with HTML metacharacters.\n",
  );

  build(dist, { CONTENT_DIR: content, VOCABULARY_DIR: vocab });

  const customPage = readFileSync(
    join(dist, "projects", "custom-label", "index.html"),
    "utf8",
  );
  assert.match(
    customPage,
    /<p class="meta">Field Notes &middot; 2026 &middot; <span class="status">shipped<\/span><\/p>/,
  );

  const escapedPage = readFileSync(
    join(dist, "projects", "escaped-label", "index.html"),
    "utf8",
  );
  assert.match(
    escapedPage,
    /<p class="meta">R&amp;D &lt;Lab&gt; &quot;One&quot; &middot; 2026 &middot; <span class="status">shipped<\/span><\/p>/,
  );
  assert.equal(
    escapedPage.includes("<Lab>"),
    false,
    "project page must not contain unescaped HTML from category labels",
  );
});

test("a link prints its title verbatim, so a project can title any link", () => {
  const content = mkdtempSync(join(tmpdir(), "portfolio-link-titles-"));
  const dist = mkdtempSync(join(tmpdir(), "portfolio-link-titles-dist-"));
  writeProject(
    content,
    "titled-links",
    `year: 2026
status: active
category: software
links:
  - title: 'Live'
    url: 'https://example.com/site'
  - title: 'itch.io'
    url: 'https://example.com/itch'
  - title: 'Jenny''s "Final" Cut (#1) = C++ 🎮'
    url: 'https://example.com/final?x=1&y=2#top'
  - title: 'Live'
    url: 'https://example.com/live-again'
  - title: '~ notes'
    url: 'https://example.com/notes'`,
  );

  build(dist, { CONTENT_DIR: content });

  const page = readFileSync(
    join(dist, "projects", "titled-links", "index.html"),
    "utf8",
  );
  const links = [
    ...page.matchAll(/<li><a href="([^"]+)">([^<]+)<\/a><\/li>/g),
  ].map(([, href, label]) => [label, href]);
  assert.deepEqual(
    links,
    [
      ["Live", "https://example.com/site"],
      ["itch.io", "https://example.com/itch"],
      [
        "Jenny's &quot;Final&quot; Cut (#1) = C++ 🎮",
        "https://example.com/final?x=1&amp;y=2#top",
      ],
      ["Live", "https://example.com/live-again"],
      ["~ notes", "https://example.com/notes"],
    ],
    "titles keep their text and casing, duplicates stay in order, and markup is escaped",
  );
});

test("a project with no links leaves the link list out", () => {
  const content = mkdtempSync(join(tmpdir(), "portfolio-no-links-"));
  const dist = mkdtempSync(join(tmpdir(), "portfolio-no-links-dist-"));
  writeProject(
    content,
    "no-links",
    `year: 2026
status: shipped
category: software`,
  );

  build(dist, { CONTENT_DIR: content });

  const page = readFileSync(
    join(dist, "projects", "no-links", "index.html"),
    "utf8",
  );

  assert.doesNotMatch(
    page,
    /class="links ruled"/,
    "no links means no link list",
  );
});

test("a project's share description is its blurb, escaped exactly once", () => {
  const content = mkdtempSync(join(tmpdir(), "portfolio-share-"));
  const dist = mkdtempSync(join(tmpdir(), "portfolio-share-dist-"));
  writeProject(
    content,
    "ampersands",
    `year: 2026
status: active
category: software`,
    `# Ampersands

Guns & roses, <3 and "quoted" text.`,
  );

  build(dist, { CONTENT_DIR: content });

  const page = readFileSync(
    join(dist, "projects", "ampersands", "index.html"),
    "utf8",
  );
  assert.match(
    page,
    /<meta name="description" content="Guns &amp; roses, &lt;3 and &quot;quoted&quot; text\.">/,
    "the blurb reaches the meta tag as text, with each character escaped once",
  );
});

describe("built site", () => {
  let output;
  let htmlFiles;

  before(async () => {
    ({ output, htmlFiles } = await sharedSite());
  });

  test("every page declares the favicon the build ships", () => {
    assert.equal(
      existsSync(join(output, "assets", "favicon.png")),
      true,
      "the icon is emitted",
    );
    for (const file of htmlFiles) {
      assert.match(
        readFileSync(file, "utf8"),
        /<link rel="icon" href="\/assets\/favicon\.png" type="image\/png">/,
        `${relative(root, file)} declares the icon`,
      );
    }
  });

  test("every page's canonical URL is the one the sitemap publishes", () => {
    const declared = htmlFiles
      .filter((file) => !relative(output, file).startsWith("404"))
      .map(
        (file) =>
          readFileSync(file, "utf8").match(
            /<link rel="canonical" href="([^"]+)">/,
          )?.[1] ?? null,
      );

    assert.deepEqual(
      declared.sort(),
      sitemapLocs(output).sort(),
      "a page's canonical URL and its sitemap loc are the same address",
    );
  });

  test("every page carries a share card built from the sky poster", () => {
    const image = `${SITE_HOST}/assets/sky-poster.png`;
    for (const file of htmlFiles) {
      const page = readFileSync(file, "utf8");
      const where = relative(root, file);
      const title = page.match(/<title>([^<]*)<\/title>/)?.[1];
      assert.ok(title, `${where} has a title`);
      const shareTitle = title.endsWith(`, ${SITE_NAME}`)
        ? title.slice(0, -`, ${SITE_NAME}`.length)
        : title;

      assert.match(
        page,
        /<meta name="description" content="[^"]+">/,
        `${where} has a description`,
      );
      assert.match(
        page,
        new RegExp(
          `<meta property="og:title" content="${escapeRegExp(shareTitle)}">`,
        ),
        `${where} previews its own title, not the site's`,
      );
      assert.match(
        page,
        /<meta property="og:description" content="[^"]+">/,
        `${where} previews a description`,
      );
      assert.match(
        page,
        /<meta property="og:type" content="website">/,
        `${where} is a website`,
      );
      assert.match(
        page,
        new RegExp(
          `<meta property="og:image" content="${escapeRegExp(image)}">`,
        ),
        `${where} previews the poster`,
      );
      assert.match(
        page,
        /<meta property="og:image:type" content="image\/png">/,
        `${where} says the card is a PNG`,
      );
      assert.match(
        page,
        /<meta property="og:image:width" content="[0-9]+">/,
        `${where} gives the card's width`,
      );
      assert.match(
        page,
        /<meta property="og:image:height" content="[0-9]+">/,
        `${where} gives the card's height`,
      );
      assert.match(
        page,
        /<meta property="og:image:alt" content="[^"]+">/,
        `${where} describes the poster`,
      );
      assert.match(
        page,
        /<meta name="twitter:card" content="summary_large_image">/,
        `${where} asks for a large card`,
      );
      assert.match(
        page,
        new RegExp(
          `<meta name="twitter:image" content="${escapeRegExp(image)}">`,
        ),
        `${where} previews the poster on X`,
      );
    }
  });

  test("the 404 asks not to be indexed and claims no address", () => {
    for (const path of ["404.html", join("404", "index.html")]) {
      const page = readFileSync(join(output, path), "utf8");
      assert.match(
        page,
        /<meta name="robots" content="noindex">/,
        `${path} is not indexed`,
      );
      assert.doesNotMatch(
        page,
        /rel="canonical"/,
        `${path} claims no canonical URL`,
      );
    }
  });

  test("every page has one h1 and real landmarks", () => {
    for (const file of htmlFiles) {
      const html = readFileSync(file, "utf8");
      const h1s = html.match(/<h1\b/g) ?? [];
      assert.equal(
        h1s.length,
        1,
        `${relative(root, file)} must have exactly one h1`,
      );
      for (const landmark of ["header", "nav", "main", "footer"]) {
        assert.match(
          html,
          new RegExp(`<${landmark}\\b`),
          `${relative(root, file)} needs a ${landmark} landmark`,
        );
      }
    }
  });

  test("every page preloads the self-hosted font", () => {
    for (const file of htmlFiles) {
      const html = readFileSync(file, "utf8");
      const where = relative(root, file);
      const links = html.match(/<link\b[^>]*>/g) ?? [];
      const preload = links.find((tag) => /\srel\s*=\s*"preload"/.test(tag));
      assert.ok(preload, `${where} has a font preload link`);
      assert.match(
        preload,
        /\shref\s*=\s*"\/assets\/fonts\/CommitMonoV143-VF\.woff2"/,
        `${where} preloads CommitMonoV143-VF.woff2`,
      );
      assert.match(
        preload,
        /\sas\s*=\s*"font"/,
        `${where} preloads the font as a font`,
      );
      assert.match(
        preload,
        /\stype\s*=\s*"font\/woff2"/,
        `${where} declares font/woff2 on the preload link`,
      );
      assert.match(html, /href="\/assets\/reset\.css"/);
      assert.match(html, /href="\/assets\/site\.css"/);
    }
  });

  test("every internal reference is absolute from /", () => {
    for (const file of htmlFiles) {
      const html = readFileSync(file, "utf8");
      for (const [, attribute, value] of html.matchAll(
        /\s(href|src)="([^"]*)"/g,
      )) {
        const external =
          attribute === "href" &&
          (value.startsWith("https://") || value.startsWith("http://"));
        if (
          value.startsWith("/") ||
          value.startsWith("#") ||
          value.startsWith("mailto:") ||
          external
        ) {
          continue;
        }
        assert.fail(
          `${relative(root, file)} has a non-absolute ${attribute}: ${value}`,
        );
      }
    }
  });
});
