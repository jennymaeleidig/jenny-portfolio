// The front page, About and Now: what a visitor meets
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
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
  withTempDir,
  writeProject,
} from "./support/site.mjs";

test("the front page lists the featured projects and leaves the others off", (t) => {
  const content = withTempDir(t, "portfolio-featured-");
  const dist = withTempDir(t, "portfolio-featured-dist-");
  writeFileSync(
    join(content, "featured-project.md"),
    `---
year: 2026
status: shipped
category: software
featured: true
---
# featured-project

On the front page.
`,
  );
  writeFileSync(
    join(content, "quiet-project.md"),
    `---
year: 2025
status: shipped
category: sound
featured: false
---
# quiet-project

Not on the front page.
`,
  );

  build(dist, { CONTENT_DIR: content });

  const home = readFileSync(join(dist, "index.html"), "utf8");
  assert.match(home, /href="\/projects\/featured-project\/"/);
  assert.doesNotMatch(home, /quiet-project/);
  assert.equal(
    statSync(join(dist, "projects", "quiet-project", "index.html")).isFile(),
    true,
  );
});

test("the front page shows exactly the featured projects as cards with category and year", (t) => {
  const content = withTempDir(t, "portfolio-front-page-");
  const dist = withTempDir(t, "portfolio-front-page-dist-");
  writeProject(
    content,
    "featured-game",
    `year: 2026
status: shipped
category: games
featured: true`,
  );
  writeProject(
    content,
    "featured-sound",
    `year: 2024
status: shipped
category: sound
featured: true`,
  );
  writeProject(
    content,
    "quiet-web",
    `year: 2025
status: shipped
category: software`,
  );

  build(dist, { CONTENT_DIR: content });

  const home = readFileSync(join(dist, "index.html"), "utf8");
  assert.match(home, /<ul class="grid featured">/);

  const cards = [...home.matchAll(/<li class="card">([\s\S]*?)<\/li>/g)].map(
    ([, card]) => card,
  );
  assert.equal(cards.length, 2, "only the featured projects are cards");
  assert.doesNotMatch(
    home,
    /card-last/,
    "no card carries a closing rule of its own",
  );
  assert.match(cards[0], /href="\/projects\/featured-game\/"/);
  assert.match(cards[0], /<p class="meta">Games &middot; 2026<\/p>/);
  assert.match(cards[1], /href="\/projects\/featured-sound\/"/);
  assert.match(cards[1], /<p class="meta">Sound &middot; 2024<\/p>/);
  assert.doesNotMatch(home, /quiet-web/);
});

test("featured cards resolve custom and HTML-escaped category labels from vocabulary", (t) => {
  const content = withTempDir(t, "portfolio-home-cat-");
  const vocab = withTempDir(t, "portfolio-home-vocab-");
  const dist = withTempDir(t, "portfolio-home-cat-dist-");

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
    "featured-custom",
    `year: 2026
status: shipped
category: field-notes
featured: true`,
  );
  writeProject(
    content,
    "featured-escaped",
    `year: 2025
status: shipped
category: lab
featured: true`,
  );

  build(dist, { CONTENT_DIR: content, VOCABULARY_DIR: vocab });

  const home = readFileSync(join(dist, "index.html"), "utf8");
  const cards = [...home.matchAll(/<li class="card">([\s\S]*?)<\/li>/g)].map(
    ([, card]) => card,
  );
  assert.equal(cards.length, 2);
  assert.match(cards[0], /<p class="meta">Field Notes &middot; 2026<\/p>/);
  assert.match(
    cards[1],
    /<p class="meta">R&amp;D &lt;Lab&gt; &quot;One&quot; &middot; 2025<\/p>/,
  );
  assert.equal(
    home.includes("<Lab>"),
    false,
    "front page must not contain unescaped HTML from category labels",
  );
});

test("a featured project with an empty blurb renders its link and omits card-blurb", (t) => {
  const metaDir = withTempDir(t, "portfolio-empty-blurb-meta-");
  const distDir = withTempDir(t, "portfolio-empty-blurb-dist-");
  const identityFile = join(root, "tests", "fixtures", "site", "identity.sh");

  writeFileSync(
    join(metaDir, "blurb-free.sh"),
    `META_SLUG='blurb-free'
META_TITLE='Blurb Free'
META_BLURB=''
META_BLURB_TEXT=''
META_YEAR='2026'
META_STATUS='shipped'
META_CATEGORY='software'
META_COVER=''
META_ORDER=''
META_PUBLICATION=''
META_FEATURED='true'
META_TAGS=()
META_LINKS=()
`,
  );
  writeFileSync(
    join(metaDir, "with-blurb.sh"),
    `META_SLUG='with-blurb'
META_TITLE='With Blurb'
META_BLURB='<p>Has a short blurb.</p>'
META_BLURB_TEXT='Has a short blurb.'
META_YEAR='2025'
META_STATUS='shipped'
META_CATEGORY='games'
META_COVER=''
META_ORDER=''
META_PUBLICATION=''
META_FEATURED='true'
META_TAGS=()
META_LINKS=()
`,
  );

  const result = spawnSync(join(root, "layouts", "home.sh"), ["/", "true"], {
    cwd: root,
    env: {
      ...process.env,
      SITE_ROOT: root,
      SITE_HOST: "https://example.com",
      META_DIR: metaDir,
      DIST: distDir,
      IDENTITY_FILE: identityFile,
      SKY_LEVERS: "",
    },
    encoding: "utf8",
  });

  assert.equal(result.status, 0, `home.sh failed: ${result.stderr}`);
  const cards = [
    ...result.stdout.matchAll(/<li class="card">([\s\S]*?)<\/li>/g),
  ].map(([, card]) => card);
  assert.equal(cards.length, 2, "both featured projects render as cards");

  assert.match(cards[0], /<a href="\/projects\/blurb-free\/">Blurb Free<\/a>/);
  assert.match(cards[0], /<p class="meta">Software &middot; 2026<\/p>/);
  assert.doesNotMatch(
    cards[0],
    /<div class="card-blurb">/,
    "an empty blurb must not render a card-blurb element",
  );

  assert.match(cards[1], /<a href="\/projects\/with-blurb\/">With Blurb<\/a>/);
  assert.match(
    cards[1],
    /<div class="card-blurb"><p>Has a short blurb\.<\/p><\/div>/,
  );
});

// About and Now are hand-written pages, so these tests give the build their
// own files rather than asserting on the fixture site's copy. One build serves
// both pages.
let editorial;
const editorialDirs = [];
after(() => {
  for (const dir of editorialDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});
function editorialSite() {
  if (editorial) return editorial;
  const dir = mkdtempSync(join(tmpdir(), "portfolio-editorial-"));
  editorialDirs.push(dir);
  const aboutFile = join(dir, "about.md");
  const nowFile = join(dir, "now.md");
  writeFileSync(
    aboutFile,
    `---
photo: /assets/sky-poster.svg
---

First paragraph.

Second paragraph.

Third paragraph.
`,
  );
  writeFileSync(
    nowFile,
    `---
updated: 1 January 2030
---

## Making

One line of prose.

## Not doing

Nothing at all.
`,
  );
  const dist = mkdtempSync(join(tmpdir(), "portfolio-editorial-dist-"));
  editorialDirs.push(dist);
  build(dist, { ABOUT_FILE: aboutFile, NOW_FILE: nowFile });
  editorial = dist;
  return dist;
}

test("About renders its prose, a photo and the primary links", () => {
  const about = readFileSync(
    join(editorialSite(), "about", "index.html"),
    "utf8",
  );

  assert.match(about, /<h1>About<\/h1>/);

  const prose = about.match(/<div class="prose">([\s\S]*?)<\/div>/)?.[1] ?? "";
  assert.equal(
    (prose.match(/<p>/g) ?? []).length,
    3,
    "About renders one paragraph per block of prose",
  );

  assert.match(
    about,
    /<img class="portrait" src="\/assets\/sky-poster\.svg" alt="Example Name"/,
  );

  const primary =
    about.match(/<ul class="links primary-links"[^>]*>([\s\S]*?)<\/ul>/)?.[1] ??
    "";
  assert.doesNotMatch(
    primary,
    /mailto:/,
    "the footer carries the email, not the About links",
  );
  assert.ok(
    primary.indexOf("https://example.com/github") <
      primary.indexOf("https://example.com/linkedin"),
    "GitHub is the first primary link",
  );
  for (const href of [
    "https://example.com/github",
    "https://example.com/linkedin",
    "https://example.com/itch",
  ]) {
    assert.match(primary, new RegExp(`href="${escapeRegExp(href)}"`));
  }
});

describe("built site", () => {
  let output;
  let htmlFiles;

  before(async () => {
    ({ output, htmlFiles } = await sharedSite());
  });

  test("the photo appears only on About", () => {
    for (const file of htmlFiles) {
      if (file === join(output, "about", "index.html")) {
        continue;
      }
      const html = readFileSync(file, "utf8");
      assert.doesNotMatch(
        html,
        /portrait/,
        `${relative(root, file)} must not show the photo`,
      );
    }
  });
});

test("Now renders a visible update date and one row per section", () => {
  const now = readFileSync(join(editorialSite(), "now", "index.html"), "utf8");

  assert.match(now, /<h1>Now<\/h1>/);
  assert.match(now, /Last updated 1 January 2030/);

  const headers = [...now.matchAll(/<th scope="col">([^<]+)<\/th>/g)].map(
    ([, text]) => text,
  );
  assert.deepEqual(headers, ["Doing", "Blurb"], "Now is a two-column table");

  const doing = [...now.matchAll(/<td class="now-doing">([^<]+)<\/td>/g)].map(
    ([, text]) => text,
  );
  assert.deepEqual(doing, ["Making", "Not doing"]);

  assert.doesNotMatch(
    now,
    /<td class="now-doing"><\/td>/,
    "the blank line after the frontmatter is not an empty row",
  );

  assert.match(
    now,
    /<td class="catalogue-blurb">\s*<p>One line of prose\.<\/p>/,
    "each section's prose sits in the Blurb column",
  );
});
