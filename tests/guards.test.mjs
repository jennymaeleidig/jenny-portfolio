// The build's guards: the failures that must name their file
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import {
  FIXTURE_ENV,
  build,
  buildFixture,
  buildScript,
  root,
  walk,
  writeProject,
} from "./support/site.mjs";

test("the build fails, naming the file, when a required field is missing", () => {
  for (const missing of ["year", "status", "category"]) {
    const content = mkdtempSync(join(tmpdir(), "portfolio-missing-"));
    const dist = mkdtempSync(join(tmpdir(), "portfolio-missing-dist-"));
    const fields = { year: "2026", status: "shipped", category: "software" };
    delete fields[missing];
    writeProject(
      content,
      `missing-${missing}`,
      Object.entries(fields)
        .map(([key, value]) => `${key}: ${value}`)
        .join("\n"),
    );

    const result = buildFixture(content, dist);
    assert.notEqual(result.status, 0, `the build must fail without ${missing}`);
    assert.match(result.stderr, new RegExp(`missing-${missing}\\.md`));
  }
});

test("the build fails, naming the file, on an unknown career field", () => {
  const career = mkdtempSync(join(tmpdir(), "portfolio-career-typo-"));
  mkdirSync(join(career, "experience"), { recursive: true });
  writeFileSync(
    join(career, "experience", "typo.md"),
    `---
employer: Captech
location: Richmond, VA
title: Engineer
start: 2020
end: 2021
colour: blue
---
`,
  );
  const dist = mkdtempSync(join(tmpdir(), "portfolio-career-typo-dist-"));

  assert.throws(
    () => build(dist, { CAREER_DIR: career }),
    (error) => {
      const failure = /** @type {{ stderr?: string, message?: string }} */ (
        error
      );
      return /typo\.md/.test(String(failure.stderr ?? failure.message));
    },
  );
});

test("the build fails, naming the file, on a non-scalar career field", () => {
  const career = mkdtempSync(join(tmpdir(), "portfolio-career-list-"));
  mkdirSync(join(career, "experience"), { recursive: true });
  writeFileSync(
    join(career, "experience", "non-scalar.md"),
    `---
employer: Captech
location: Richmond, VA
title: Engineer
start: 2020
end: 2021
tags:
  - bash
---
`,
  );
  const dist = mkdtempSync(join(tmpdir(), "portfolio-career-list-dist-"));

  assert.throws(
    () => build(dist, { CAREER_DIR: career }),
    (error) => {
      const failure = /** @type {{ stderr?: string, message?: string }} */ (
        error
      );
      return /non-scalar\.md/.test(String(failure.stderr ?? failure.message));
    },
  );
});

test("the build fails on a filename outside ^[a-z0-9-]+$", () => {
  const content = mkdtempSync(join(tmpdir(), "portfolio-filename-"));
  const dist = mkdtempSync(join(tmpdir(), "portfolio-filename-dist-"));
  writeProject(
    content,
    "Broadcast Live",
    `year: 2026
status: shipped
category: games`,
  );

  const result = buildFixture(content, dist);

  assert.notEqual(result.status, 0, "the build must fail");
  assert.match(result.stderr, /Broadcast Live\.md/);
});

test("the build fails on a Tags: line with shell metacharacters and does not execute it", () => {
  const content = mkdtempSync(join(tmpdir(), "portfolio-tags-cmdi-"));
  const dist = mkdtempSync(join(tmpdir(), "portfolio-tags-cmdi-dist-"));
  const canaryDir = mkdtempSync(join(tmpdir(), "portfolio-tags-canary-"));
  const canaryPath = join(canaryDir, "cmdi-canary.txt");
  const encodedPath = canaryPath.slice(1).split("/").join("${s}");
  const payload = `x;s=$(pwd);s=\${s:0:1};echo\${IFS}injected>\${s}${encodedPath}`;

  writeProject(
    content,
    "tagged-cmdi",
    `year: 2026
status: shipped
category: software`,
    `# Tagged CMDI\n\nOpening paragraph.\n\nTags: ${payload}\n`,
  );

  const result = buildFixture(content, dist);

  assert.notEqual(result.status, 0, "the build must fail on a Tags: line");
  assert.match(result.stderr, /tagged-cmdi\.md/);
  assert.equal(
    existsSync(canaryPath),
    false,
    "the build must not execute commands from a Tags: line",
  );
});

test("the build fails on a Tags: line with path traversal and writes nothing outside staging", () => {
  const content = mkdtempSync(join(tmpdir(), "portfolio-tags-traversal-"));
  const dist = mkdtempSync(join(tmpdir(), "portfolio-tags-traversal-dist-"));
  const probeDir = mkdtempSync(join(tmpdir(), "portfolio-tags-probe-"));
  const escapeTarget = join(probeDir, "escape-canary");

  writeProject(
    content,
    "tagged-traversal",
    `year: 2026
status: shipped
category: software`,
    `# Tagged Traversal\n\nOpening paragraph.\n\ntags: ../../../../..${escapeTarget}\n`,
  );

  const result = buildFixture(content, dist);

  assert.notEqual(result.status, 0, "the build must fail on a tags: line");
  assert.match(result.stderr, /tagged-traversal\.md/);
  assert.equal(
    existsSync(escapeTarget),
    false,
    "no file may be created outside the staging directory",
  );
});

test("vendored jenny ignores unsafe tag tokens and generates valid tag indexes without eval", () => {
  const staging = mkdtempSync(join(tmpdir(), "portfolio-jenny-direct-"));
  const dist = mkdtempSync(join(tmpdir(), "portfolio-jenny-direct-dist-"));
  const customTmp = mkdtempSync(join(tmpdir(), "portfolio-jenny-direct-tmp-"));
  const canaryPath = join(customTmp, "direct-cmdi-canary.txt");
  const escapePath = join(customTmp, "escape-canary");
  const encodedPath = canaryPath.slice(1).split("/").join("${s}");
  const payload = `x;s=$(pwd);s=\${s:0:1};echo\${IFS}injected>\${s}${encodedPath}`;

  writeFileSync(
    join(staging, ".blogrc"),
    `export BLOG_HOST=https://example.com
export SITE_HOST=https://example.com
export BLOG_TITLE=Test
export POSTS_PER_PAGE=100
export SUPPRESS_UTILS_WARN=1
export DIST=${JSON.stringify(dist)}
export MARKDOWN_COMMAND="cmark-gfm"
`,
  );
  writeFileSync(
    join(staging, "2026-01-01 crafted.md"),
    `# Crafted\n\nBody text.\n\nTags: valid-tag ../escape-canary ${payload}\n`,
  );

  const result = spawnSync(
    join(root, "vendor", "jenny", "bin", "jenny"),
    ["-n"],
    {
      cwd: staging,
      env: { ...process.env, TMPDIR: customTmp, SUPPRESS_UTILS_WARN: "1" },
      encoding: "utf8",
    },
  );

  assert.equal(result.status, 0, `jenny failed: ${result.stderr}`);
  assert.equal(
    existsSync(canaryPath),
    false,
    "jenny must not execute shell commands from tag tokens",
  );
  assert.equal(
    existsSync(escapePath),
    false,
    "jenny must not write tag files outside its temp directory",
  );
  assert.equal(
    existsSync(join(dist, "tag", "valid-tag", "index.html")),
    true,
    "valid tag tokens should still generate a tag index",
  );
});

test("identity links come from one source that About and the front page read", () => {
  const identity = join(
    mkdtempSync(join(tmpdir(), "portfolio-identity-")),
    "identity.sh",
  );
  writeFileSync(
    identity,
    `FULL_NAME="Hello Example"
SITE_NAME="Hello Example"
PORTFOLIO=https://example.com
TAGLINE="Test Tagline"
LOCATION="Example City, EX"
EMAIL=hello@example.com
GITHUB=https://example.com/github
LINKEDIN=https://example.com/linkedin
ITCH=https://example.com/itch
PRIMARY_LINKS=("GitHub"$'\t'"https://example.com/github" "LinkedIn"$'\t'"https://example.com/linkedin" "itch.io"$'\t'"https://example.com/itch")
`,
  );
  const dist = mkdtempSync(join(tmpdir(), "portfolio-identity-dist-"));

  build(dist, { IDENTITY_FILE: identity });

  const about = readFileSync(join(dist, "about", "index.html"), "utf8");
  const home = readFileSync(join(dist, "index.html"), "utf8");
  const primary =
    about.match(/<ul class="links primary-links"[^>]*>([\s\S]*?)<\/ul>/)?.[1] ??
    "";
  assert.doesNotMatch(primary, /mailto:/);
  assert.match(primary, /https:\/\/example\.com\/github/);
  assert.match(
    home,
    /<footer class="site-footer"><a href="mailto:hello@example\.com">hello@example\.com<\/a><span class="site-separator" aria-hidden="true">·<\/span><span class="site-location">Example City, EX<\/span>/,
    "the footer shows the email and, after a dot, the location as plain text",
  );
  assert.match(
    home,
    /<p class="lede">Test Tagline<\/p>/,
    "the front page lede is the tagline",
  );
});

test("the build fails when a project page is not emitted", () => {
  const content = mkdtempSync(join(tmpdir(), "portfolio-unemitted-"));
  const dist = mkdtempSync(join(tmpdir(), "portfolio-unemitted-dist-"));
  writeFileSync(
    join(content, "future-page.md"),
    `---
year: 9999
status: shipped
category: software
---
# future-page

This page is scheduled, so jenny skips it.
`,
  );

  const result = buildFixture(content, dist);

  assert.notEqual(
    result.status,
    0,
    "the build must fail when a page is missing",
  );
  assert.match(result.stderr, /future-page/);
});

test("the build fails, naming the file, when a project cannot be staged", () => {
  const content = mkdtempSync(join(tmpdir(), "portfolio-content-"));
  writeFileSync(
    join(content, "broken.md"),
    "# No frontmatter\n\nThis project cannot be dated.\n",
  );
  const dist = mkdtempSync(join(tmpdir(), "portfolio-broken-"));

  const result = buildFixture(content, dist);

  assert.notEqual(result.status, 0, "the build must fail");
  assert.match(result.stderr, /broken\.md/);
});

test("the build cleans its output directory before generating", () => {
  const dist = mkdtempSync(join(tmpdir(), "portfolio-clean-"));
  build(dist);
  writeFileSync(join(dist, "stale.html"), "left over from an earlier build");

  build(dist);

  assert.equal(readdirSync(dist).includes("stale.html"), false);
  assert.equal(statSync(join(dist, "index.html")).isFile(), true);
});

test("the build fails, naming the file, when a project title contains control characters", () => {
  const us = "\x1f";
  const tab = "\t";
  const markerUsBlurb = '<span data-xss-marker="1">injected</span>';
  const markerUsYear = '<span data-xss-marker="2">post-year</span>';
  const markerTabBlurb = '<span data-xss-marker="3">tab-injected</span>';

  const cases = [
    [
      "demo-us",
      `year: 2026
status: shipped
category: games
featured: false`,
      `# Demo${us}${markerUsBlurb}${us}software${us}${markerUsYear}${us}true\n\nNormal blurb.\n`,
      [markerUsBlurb, markerUsYear],
    ],
    [
      "demo-tab",
      `year: 2026
status: shipped
category: games
featured: true`,
      `# TabDemo${tab}${markerTabBlurb}\n\nNormal blurb.\n`,
      [markerTabBlurb],
    ],
    [
      "demo-del",
      `year: 2026
status: shipped
category: games`,
      "# DelDemo\x7fTitle\n\nNormal blurb.\n",
      [],
    ],
  ];

  for (const [slug, frontmatter, body, markers] of cases) {
    const content = mkdtempSync(join(tmpdir(), `portfolio-${slug}-`));
    const dist = mkdtempSync(join(tmpdir(), `portfolio-${slug}-dist-`));
    writeProject(content, slug, frontmatter, body);

    const result = buildFixture(content, dist);

    assert.notEqual(
      result.status,
      0,
      `${slug} must fail staging on control characters in H1 title`,
    );
    assert.match(result.stderr, new RegExp(`${slug}\\.md`));
    assert.match(result.stderr, /control characters/);

    for (const marker of markers) {
      for (const page of [
        join(dist, "index.html"),
        join(dist, "work", "projects", "index.html"),
        join(dist, "work", "software", "index.html"),
        join(dist, "projects", slug, "index.html"),
      ]) {
        if (existsSync(page)) {
          assert.equal(
            readFileSync(page, "utf8").includes(marker),
            false,
            `${page} must not contain unescaped marker`,
          );
        }
      }
    }
  }
});

test("the build fails, naming the file, when staged record fields contain control characters", () => {
  const us = "\x1f";
  const cases = [
    [
      "blurb-us",
      `year: 2026
status: shipped
category: software`,
      `# Blurb US\n\nOpening${us}paragraph.\n`,
    ],
    [
      "blurb-tab",
      `year: 2026
status: shipped
category: software`,
      "# Blurb Tab\n\nOpening\tparagraph.\n",
    ],
    [
      "cover-us",
      `year: 2026
status: shipped
category: software
cover: /assets/sky-poster.svg${us}extra`,
      "# Cover US\n\nOpening paragraph.\n",
    ],
    [
      "pub-us",
      `year: 2026
status: shipped
category: articles
publication: https://example.com/article${us}extra`,
      "# Pub US\n\nOpening paragraph.\n",
    ],
  ];

  for (const [slug, frontmatter, body] of cases) {
    const content = mkdtempSync(join(tmpdir(), `portfolio-${slug}-`));
    const dist = mkdtempSync(join(tmpdir(), `portfolio-${slug}-dist-`));
    writeProject(content, slug, frontmatter, body);

    const result = buildFixture(content, dist);

    assert.notEqual(
      result.status,
      0,
      `${slug} must fail staging on control characters`,
    );
    assert.match(result.stderr, new RegExp(`${slug}\\.md`));
    assert.match(result.stderr, /control characters/);
  }
});

test("layouts/home.sh does not split card fields on tabs and layouts/post.sh escapes year", () => {
  const metaDir = mkdtempSync(join(tmpdir(), "portfolio-layout-meta-"));
  const distDir = mkdtempSync(join(tmpdir(), "portfolio-layout-dist-"));
  const identityFile = join(root, "tests", "fixtures", "site", "identity.sh");
  const tabMarker = '<span data-xss-marker="tab">injected</span>';
  const yearMarker = '<span data-xss-marker="year">2026</span>';

  writeFileSync(
    join(metaDir, "demo.sh"),
    `META_SLUG='demo'
META_TITLE='Demo\t${tabMarker}'
META_BLURB='<p>Safe blurb.</p>'
META_BLURB_TEXT='Safe blurb.'
META_YEAR='${yearMarker}'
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

  const env = {
    ...process.env,
    SITE_ROOT: root,
    SITE_HOST: "https://example.com",
    META_DIR: metaDir,
    DIST: distDir,
    IDENTITY_FILE: identityFile,
    SKY_LEVERS: "",
  };

  const homeResult = spawnSync(
    join(root, "layouts", "home.sh"),
    ["/", "true"],
    { cwd: root, env, encoding: "utf8" },
  );
  assert.equal(homeResult.status, 0, `home.sh failed: ${homeResult.stderr}`);
  assert.equal(
    homeResult.stdout.includes(tabMarker),
    false,
    "home.sh must not emit unescaped HTML when a title contains a tab",
  );
  assert.match(
    homeResult.stdout,
    /&lt;span data-xss-marker=&quot;tab&quot;&gt;/,
  );

  const postResult = spawnSync(join(root, "layouts", "post.sh"), [], {
    cwd: root,
    env: {
      ...env,
      POST_URL: "/post/demo.html",
      POST_CONTENTS: "<p>Body.</p>",
    },
    encoding: "utf8",
  });
  assert.equal(postResult.status, 0, `post.sh failed: ${postResult.stderr}`);
  assert.equal(
    postResult.stdout.includes(yearMarker),
    false,
    "post.sh must not emit unescaped HTML from META_YEAR",
  );
  assert.match(
    postResult.stdout,
    /&lt;span data-xss-marker=&quot;year&quot;&gt;2026&lt;\/span&gt;/,
  );
});

test("the build rejects cover paths that traverse outside /assets/ or point outside it", () => {
  const canaryDir = mkdtempSync(join(tmpdir(), "portfolio-cover-canary-"));
  const canaryPath = join(canaryDir, "canary.txt");
  writeFileSync(canaryPath, "benign canary\n");

  const traversalFromRoot = `/../../../../../../../..${canaryPath}`;
  const traversalFromAssets = `/assets/../../../../../../../..${canaryPath}`;

  const badCases = [
    ["cover-traversal-root", traversalFromRoot],
    ["cover-traversal-assets", traversalFromAssets],
    ["cover-outside-assets", "/scripts/build.sh"],
    ["cover-assets-dir", "/assets/"],
    ["cover-ctrl", "/assets/sky-poster.svg\x1fextra"],
  ];

  for (const [slug, cover] of badCases) {
    const content = mkdtempSync(join(tmpdir(), `portfolio-${slug}-`));
    const dist = mkdtempSync(join(tmpdir(), `portfolio-${slug}-dist-`));
    writeProject(
      content,
      slug,
      `year: 2026
status: shipped
category: software
cover: ${cover}`,
    );

    const result = buildFixture(content, dist);
    assert.notEqual(result.status, 0, `${slug} must fail build`);
    assert.match(result.stderr, new RegExp(`${slug}\\.md`));
  }

  // stage.sh also rejects non-/assets/ and .. traversal even when site_root is omitted.
  for (const [slug, cover] of [
    ["stage-no-root-outside", "/scripts/build.sh"],
    ["stage-no-root-traversal", "/assets/../scripts/build.sh"],
  ]) {
    const content = mkdtempSync(join(tmpdir(), `portfolio-${slug}-`));
    const staging = mkdtempSync(join(tmpdir(), `portfolio-${slug}-staging-`));
    const meta = mkdtempSync(join(tmpdir(), `portfolio-${slug}-meta-`));
    writeProject(
      content,
      slug,
      `year: 2026
status: shipped
category: software
cover: ${cover}`,
    );
    const result = spawnSync(
      join(root, "scripts", "stage.sh"),
      [content, staging, meta],
      { cwd: root, encoding: "utf8" },
    );
    assert.notEqual(
      result.status,
      0,
      `${slug} must fail staging without site_root`,
    );
    assert.match(result.stderr, new RegExp(`${slug}\\.md`));
  }
});

test("the build rejects About photo paths outside /assets/, with traversal, or with control characters, and accepts valid or omitted photos", () => {
  const canaryDir = mkdtempSync(join(tmpdir(), "portfolio-photo-canary-"));
  const canaryPath = join(canaryDir, "canary.txt");
  writeFileSync(canaryPath, "benign canary\n");
  const minimalContent = mkdtempSync(join(tmpdir(), "portfolio-photo-proj-"));
  writeProject(
    minimalContent,
    "sample",
    `year: 2026
status: shipped
category: software`,
  );

  const badPhotos = [
    ["traversal-root", `/../../../../../../../..${canaryPath}`],
    ["traversal-assets", `/assets/../../../../../../../..${canaryPath}`],
    ["outside-assets", "/scripts/build.sh"],
    ["assets-dir", "/assets/"],
    ["relative", "assets/sky-poster.svg"],
    ["ctrl", "/assets/sky-poster.svg\x1fextra"],
  ];

  for (const [label, photo] of badPhotos) {
    const dir = mkdtempSync(join(tmpdir(), `portfolio-photo-${label}-`));
    const aboutFile = join(dir, "about.md");
    const dist = mkdtempSync(join(tmpdir(), `portfolio-photo-${label}-dist-`));
    writeFileSync(
      aboutFile,
      `---
photo: ${photo}
---

About prose.
`,
    );

    const result = spawnSync(buildScript, [dist], {
      cwd: root,
      env: {
        ...process.env,
        ...FIXTURE_ENV,
        CONTENT_DIR: minimalContent,
        ABOUT_FILE: aboutFile,
      },
      encoding: "utf8",
    });
    assert.notEqual(result.status, 0, `photo (${label}) must fail build`);
  }

  // Omitted photo still builds.
  const omittedDir = mkdtempSync(join(tmpdir(), "portfolio-photo-omitted-"));
  const omittedAbout = join(omittedDir, "about.md");
  const omittedDist = mkdtempSync(
    join(tmpdir(), "portfolio-photo-omitted-dist-"),
  );
  writeFileSync(omittedAbout, "About prose without a photo.\n");
  const omittedResult = spawnSync(buildScript, [omittedDist], {
    cwd: root,
    env: {
      ...process.env,
      ...FIXTURE_ENV,
      CONTENT_DIR: minimalContent,
      ABOUT_FILE: omittedAbout,
    },
    encoding: "utf8",
  });
  assert.equal(
    omittedResult.status,
    0,
    `omitted photo must build: ${omittedResult.stderr}`,
  );
});

test("the build rejects cover and photo symlinks under assets/ pointing outside SITE_ROOT/assets", () => {
  const siteRoot = mkdtempSync(join(tmpdir(), "portfolio-symlink-site-"));
  for (const dir of ["scripts", "layouts", "vocabulary", "vendor"]) {
    cpSync(join(root, dir), join(siteRoot, dir), { recursive: true });
  }
  mkdirSync(join(siteRoot, "assets"), { recursive: true });
  copyFileSync(
    join(root, "assets", "sky-poster.svg"),
    join(siteRoot, "assets", "sky-poster.svg"),
  );

  const canaryDir = mkdtempSync(join(tmpdir(), "portfolio-symlink-canary-"));
  const canaryPath = join(canaryDir, "canary.txt");
  writeFileSync(canaryPath, "outside asset\n");
  symlinkSync(canaryPath, join(siteRoot, "assets", "escape-link.txt"));
  symlinkSync(
    join(siteRoot, "assets", "sky-poster.svg"),
    join(siteRoot, "assets", "valid-link.svg"),
  );

  const isolatedBuild = join(siteRoot, "scripts", "build.sh");

  // 1. Cover symlink escaping assets/ must fail.
  const coverContent = mkdtempSync(join(tmpdir(), "portfolio-sym-cover-"));
  const coverDist = mkdtempSync(join(tmpdir(), "portfolio-sym-cover-dist-"));
  writeProject(
    coverContent,
    "sym-cover",
    `year: 2026
status: shipped
category: software
cover: /assets/escape-link.txt`,
  );
  const coverResult = spawnSync(isolatedBuild, [coverDist], {
    cwd: siteRoot,
    env: { ...process.env, ...FIXTURE_ENV, CONTENT_DIR: coverContent },
    encoding: "utf8",
  });
  assert.notEqual(
    coverResult.status,
    0,
    "cover symlink escaping assets/ must fail build",
  );
  assert.match(coverResult.stderr, /sym-cover\.md/);

  // 2. Photo symlink escaping assets/ must fail.
  const photoDir = mkdtempSync(join(tmpdir(), "portfolio-sym-photo-"));
  const photoAbout = join(photoDir, "about.md");
  const photoDist = mkdtempSync(join(tmpdir(), "portfolio-sym-photo-dist-"));
  writeFileSync(
    photoAbout,
    `---
photo: /assets/escape-link.txt
---

About prose.
`,
  );
  const photoResult = spawnSync(isolatedBuild, [photoDist], {
    cwd: siteRoot,
    env: { ...process.env, ...FIXTURE_ENV, ABOUT_FILE: photoAbout },
    encoding: "utf8",
  });
  assert.notEqual(
    photoResult.status,
    0,
    "photo symlink escaping assets/ must fail build",
  );
  assert.match(photoResult.stderr, /About photo/);

  // 3. Valid /assets/ file (and symlink staying inside assets/) must still build.
  const okContent = mkdtempSync(join(tmpdir(), "portfolio-sym-ok-"));
  const okAbout = join(photoDir, "about-ok.md");
  const okDist = mkdtempSync(join(tmpdir(), "portfolio-sym-ok-dist-"));
  writeProject(
    okContent,
    "valid-cover",
    `year: 2026
status: shipped
category: software
cover: /assets/valid-link.svg`,
  );
  writeFileSync(
    okAbout,
    `---
photo: /assets/sky-poster.svg
---

About prose.
`,
  );
  const okResult = spawnSync(isolatedBuild, [okDist], {
    cwd: siteRoot,
    env: {
      ...process.env,
      ...FIXTURE_ENV,
      CONTENT_DIR: okContent,
      ABOUT_FILE: okAbout,
    },
    encoding: "utf8",
  });
  assert.equal(
    okResult.status,
    0,
    `valid /assets/ cover and photo must build: ${okResult.stderr}`,
  );
});

test("vocabulary labels with HTML metacharacters are escaped across work and career pages", () => {
  const vocab = mkdtempSync(join(tmpdir(), "portfolio-vocab-escape-"));
  cpSync(join(root, "vocabulary"), vocab, { recursive: true });

  writeFileSync(
    join(vocab, "categories"),
    readFileSync(join(vocab, "categories"), "utf8").replace(
      /^games=.*$/m,
      'games=Games<span data-canary="1"></span>',
    ),
  );
  writeFileSync(
    join(vocab, "career-sections"),
    readFileSync(join(vocab, "career-sections"), "utf8")
      .replace(/^experience=.*$/m, 'experience=Experience" data-canary="1')
      .replace(
        /^volunteering=.*$/m,
        'volunteering=Volunteering<span data-canary="1"></span>',
      ),
  );

  const dist = mkdtempSync(join(tmpdir(), "portfolio-vocab-escape-dist-"));
  build(dist, { VOCABULARY_DIR: vocab });

  const workIndex = readFileSync(
    join(dist, "work", "projects", "index.html"),
    "utf8",
  );
  assert.match(
    workIndex,
    /Games&lt;span data-canary=&quot;1&quot;&gt;&lt;\/span&gt;/,
  );
  assert.equal(
    workIndex.includes('<span data-canary="1">'),
    false,
    "work/projects/index.html must not contain unescaped HTML from category labels",
  );

  const careerIndex = readFileSync(
    join(dist, "work", "career", "index.html"),
    "utf8",
  );
  assert.match(careerIndex, /Experience&quot; data-canary=&quot;1/);
  assert.match(
    careerIndex,
    /Volunteering&lt;span data-canary=&quot;1&quot;&gt;&lt;\/span&gt;/,
  );
  assert.equal(
    careerIndex.includes('<span data-canary="1">'),
    false,
    "work/career/index.html must not contain unescaped HTML from career section labels",
  );
  assert.equal(
    careerIndex.includes('data-canary="1"'),
    false,
    "work/career/index.html must not contain unescaped attributes from career section labels",
  );

  const careerExperience = readFileSync(
    join(dist, "work", "career", "experience", "index.html"),
    "utf8",
  );
  assert.match(
    careerExperience,
    /aria-label="Experience&quot; data-canary=&quot;1"/,
  );
  assert.equal(
    careerExperience.includes('aria-label="Experience" data-canary="1"'),
    false,
    "work/career/experience/index.html must escape aria-label",
  );
});

test("the build fails when a vocabulary word contains non-slug characters", () => {
  const cases = [
    ["categories", 'canary" data-canary "=Canary\n'],
    ["career-sections", "bad/section=Bad Section\n"],
  ];

  for (const [domain, badLine] of cases) {
    const vocab = mkdtempSync(join(tmpdir(), `portfolio-vocab-bad-${domain}-`));
    cpSync(join(root, "vocabulary"), vocab, { recursive: true });
    writeFileSync(
      join(vocab, domain),
      `${readFileSync(join(vocab, domain), "utf8")}${badLine}`,
    );

    const dist = mkdtempSync(
      join(tmpdir(), `portfolio-vocab-bad-${domain}-dist-`),
    );
    const result = spawnSync(buildScript, [dist], {
      cwd: root,
      env: { ...process.env, ...FIXTURE_ENV, VOCABULARY_DIR: vocab },
      encoding: "utf8",
    });

    assert.notEqual(
      result.status,
      0,
      `build must fail on invalid vocabulary word in ${domain}`,
    );
    assert.match(result.stderr, /invalid vocabulary word/);
  }
});

test("the build rejects vocabulary path-traversal words and writes nothing outside DIST", () => {
  for (const [domain, entry] of [
    ["categories", "../../pt-canary=Canary"],
    ["career-sections", "../../pt-canary=Canary"],
    ["career-sections", "../../../pt-canary=Canary"],
  ]) {
    const outRoot = mkdtempSync(join(tmpdir(), `portfolio-vocab-${domain}-`));
    const dist = join(outRoot, "dist");
    const vocabCopy = join(outRoot, "vocabulary");
    cpSync(join(root, "vocabulary"), vocabCopy, { recursive: true });
    appendFileSync(join(vocabCopy, domain), `${entry}\n`);

    const result = spawnSync(buildScript, [dist], {
      cwd: root,
      env: { ...process.env, ...FIXTURE_ENV, VOCABULARY_DIR: vocabCopy },
      encoding: "utf8",
    });

    assert.notEqual(
      result.status,
      0,
      `the build must fail when ${domain} contains ${entry}`,
    );
    assert.match(result.stderr, new RegExp(domain));
    assert.match(result.stderr, /pt-canary/);
    assert.equal(
      existsSync(join(outRoot, "pt-canary")),
      false,
      "no directory or file may be created outside DIST",
    );
    assert.equal(
      existsSync(join(dist, "pt-canary")),
      false,
      "no traversal target may be created inside DIST",
    );
  }
});

test("route_output rejects traversal, empty, backslash, and relative addresses", () => {
  const dist = mkdtempSync(join(tmpdir(), "portfolio-route-output-"));
  const routesScript = join(root, "scripts", "routes.sh");

  for (const badAddress of [
    "",
    "work/games/",
    "/work/../pt-canary/",
    "/work/./games/",
    "/..",
    "/.",
    "//",
    "/work//games/",
    "/work/games//",
    "/work/a\\b/",
  ]) {
    const result = spawnSync(
      "bash",
      [
        "-c",
        'set -euo pipefail; source "$1"; route_output "$2"',
        "_",
        routesScript,
        badAddress,
      ],
      {
        cwd: root,
        env: { ...process.env, DIST: dist },
        encoding: "utf8",
      },
    );
    assert.notEqual(
      result.status,
      0,
      `route_output must reject ${JSON.stringify(badAddress)}`,
    );
    assert.equal(result.stdout, "");
  }
});

test("the build succeeds when DIST is accessed through a symlink", () => {
  const base = mkdtempSync(join(tmpdir(), "portfolio-symlink-dist-"));
  const realParent = join(base, "real");
  const linkParent = join(base, "link");
  mkdirSync(realParent);
  symlinkSync(realParent, linkParent);
  const distViaLink = join(linkParent, "dist");

  build(distViaLink);

  assert.equal(existsSync(join(realParent, "dist", "index.html")), true);
  assert.equal(
    existsSync(join(realParent, "dist", "work", "games", "index.html")),
    true,
  );
});

test("scripts/stage.sh stays within its external-process budget across multiple projects", () => {
  const projectCount = 6;
  const content = mkdtempSync(join(tmpdir(), "portfolio-stage-budget-"));
  const staging = mkdtempSync(join(tmpdir(), "portfolio-stage-budget-stg-"));
  const meta = mkdtempSync(join(tmpdir(), "portfolio-stage-budget-meta-"));
  const shimDir = mkdtempSync(join(tmpdir(), "portfolio-stage-budget-bin-"));
  const logFile = join(shimDir, "calls.log");

  for (let i = 1; i <= projectCount; i += 1) {
    writeProject(
      content,
      `project-${i}`,
      `year: 2026
status: shipped
category: software
tags: [bash, perf]
links:
  - title: 'Repo ${i}'
    url: 'https://example.com/${i}'`,
      `# Project ${i}\n\nOpening paragraph for project ${i}.\n`,
    );
  }

  const tracked = ["awk", "basename", "cut", "grep", "head", "mkdir", "sed"];
  const realPath = process.env.PATH ?? "/usr/bin:/bin";
  for (const tool of tracked) {
    const shimPath = join(shimDir, tool);
    writeFileSync(
      shimPath,
      `#!/bin/sh
printf '%s\\n' '${tool}' >> ${JSON.stringify(logFile)}
PATH=${JSON.stringify(realPath)} exec ${tool} "$@"
`,
    );
    chmodSync(shimPath, 0o755);
  }

  const result = spawnSync(
    join(root, "scripts", "stage.sh"),
    [content, staging, meta],
    {
      cwd: root,
      env: { ...process.env, PATH: `${shimDir}:${realPath}` },
      encoding: "utf8",
    },
  );
  assert.equal(result.status, 0, `stage.sh failed: ${result.stderr}`);

  const counts = Object.fromEntries(tracked.map((tool) => [tool, 0]));
  if (existsSync(logFile)) {
    for (const line of readFileSync(logFile, "utf8").trim().split("\n")) {
      if (line in counts) counts[line] += 1;
    }
  }

  assert.equal(counts.basename, 0, "stage.sh must not spawn basename");
  assert.equal(counts.head, 0, "stage.sh must not spawn head");
  assert.ok(
    counts.sed <= 1,
    `stage.sh should spawn sed at most once (for .catalogue.usv), saw ${counts.sed}`,
  );
  assert.ok(
    counts.cut <= 1,
    `stage.sh should spawn cut at most once (for .catalogue.usv), saw ${counts.cut}`,
  );
  assert.equal(counts.grep, 0, "stage.sh must not spawn grep");
  assert.ok(
    counts.mkdir <= 1,
    `stage.sh should spawn mkdir at most once, saw ${counts.mkdir}`,
  );
  assert.ok(
    counts.awk <= projectCount * 4,
    `stage.sh should spawn at most ${projectCount * 4} awk processes, saw ${counts.awk}`,
  );
});

test("vendored jenny handles drafts, scheduled posts, duplicate slugs, incremental bloglock rebuilds, quoted titles, and tags", () => {
  const staging = mkdtempSync(join(tmpdir(), "portfolio-jenny-behavior-"));
  const dist = mkdtempSync(join(tmpdir(), "portfolio-jenny-behavior-dist-"));
  const jennyBin = join(root, "vendor", "jenny", "bin", "jenny");

  writeFileSync(
    join(staging, ".blogrc"),
    `export BLOG_HOST=https://example.com
export BLOG_TITLE="Test Blog"
export POSTS_PER_PAGE=100
export SUPPRESS_UTILS_WARN=1
export DIST=${JSON.stringify(dist)}
export MARKDOWN_COMMAND="cmark-gfm"
`,
  );

  writeFileSync(
    join(staging, "draft-note.md"),
    "# Draft Note\n\nThis draft must be skipped.\n",
  );
  writeFileSync(
    join(staging, "2099-01-01 future-post.md"),
    "# Future Post\n\nThis scheduled post must be skipped.\n",
  );
  // Filename with spaces, quotes and escaped backslash in title, no trailing newline, valid + unsafe tag.
  writeFileSync(
    join(staging, "2025-01-01 same slug.md"),
    '# First "Quoted" \\\\ Title\n\nFirst body.\n\nTags: alpha ../bad-tag',
  );
  // Duplicate slug with lowercase tags: line (must be stripped from rendered HTML).
  writeFileSync(
    join(staging, "2026-01-01 same slug.md"),
    "# Second Post\n\nSecond body.\n\ntags: alpha beta\n",
  );

  const firstRun = spawnSync(jennyBin, ["-n"], {
    cwd: staging,
    env: { ...process.env, SUPPRESS_UTILS_WARN: "1" },
    encoding: "utf8",
  });

  assert.equal(firstRun.status, 0, `jenny -n failed: ${firstRun.stderr}`);
  assert.match(firstRun.stdout, /Draft: draft-note\.md/);
  assert.match(firstRun.stdout, /Scheduled: 2099-01-01 future-post\.md/);
  assert.equal(existsSync(join(dist, "post", "draft-note.html")), false);
  assert.equal(existsSync(join(dist, "post", "future-post.html")), false);
  assert.equal(existsSync(join(dist, "post", "same-slug.html")), true);
  assert.equal(existsSync(join(dist, "post", "same-slug-2.html")), true);

  const secondPostHtml = readFileSync(
    join(dist, "post", "same-slug-2.html"),
    "utf8",
  );
  assert.match(secondPostHtml, /Second body\./);
  assert.equal(
    secondPostHtml.includes("tags: alpha beta"),
    false,
    "lowercase tags: line must be stripped from rendered post body",
  );

  const indexHtml = readFileSync(join(dist, "index.html"), "utf8");
  assert.match(indexHtml, /First "Quoted" \\ Title/);
  assert.match(indexHtml, /\/post\/same-slug\.html/);
  assert.match(indexHtml, /\/post\/same-slug-2\.html/);

  const feedXml = readFileSync(join(dist, "feed.xml"), "utf8");
  assert.match(feedXml, /<title>First "Quoted" \\ Title<\/title>/);
  assert.match(feedXml, /<pubDate>[^<]+<\/pubDate>/);

  assert.equal(existsSync(join(dist, "tag", "alpha", "index.html")), true);
  assert.equal(existsSync(join(dist, "tag", "beta", "index.html")), true);
  assert.equal(existsSync(join(dist, "tag", "bad-tag")), false);

  const lockAfterFirst = readFileSync(join(staging, ".bloglock"), "utf8")
    .trim()
    .split("\n");
  assert.equal(lockAfterFirst.length, 2);
  assert.match(lockAfterFirst[0], /^same-slug /);
  assert.match(lockAfterFirst[1], /^same-slug-2 /);

  // Incremental rebuild without -n: modify only the second post.
  writeFileSync(
    join(staging, "2026-01-01 same slug.md"),
    "# Second Post\n\nUpdated second body.\n\ntags: alpha beta\n",
  );

  const secondRun = spawnSync(jennyBin, [], {
    cwd: staging,
    env: { ...process.env, SUPPRESS_UTILS_WARN: "1" },
    encoding: "utf8",
  });

  assert.equal(
    secondRun.status,
    0,
    `incremental jenny failed: ${secondRun.stderr}`,
  );
  assert.doesNotMatch(secondRun.stdout, /[+↑] \/post\/same-slug\.html/);
  assert.match(secondRun.stdout, /↑ \/post\/same-slug-2\.html/);

  const updatedHtml = readFileSync(
    join(dist, "post", "same-slug-2.html"),
    "utf8",
  );
  assert.match(updatedHtml, /Updated second body\./);

  const lockAfterSecond = readFileSync(join(staging, ".bloglock"), "utf8")
    .trim()
    .split("\n");
  assert.equal(lockAfterSecond.length, 2);
  assert.equal(lockAfterSecond[0], lockAfterFirst[0]);
  assert.notEqual(lockAfterSecond[1], lockAfterFirst[1]);
});

test("vendored jenny bounds per-post helper subprocesses", () => {
  const base = mkdtempSync(join(tmpdir(), "portfolio-jenny-subprocs-"));
  const staging = join(base, "staging");
  const dist = join(base, "dist");
  const layouts = join(base, "layouts");
  const shimDir = join(base, "shims");
  const logFile = join(base, "calls.log");
  mkdirSync(staging);
  mkdirSync(dist);
  mkdirSync(layouts);
  mkdirSync(shimDir);

  for (const name of ["post.sh", "index.sh", "rss2.sh"]) {
    const p = join(layouts, name);
    writeFileSync(p, "#!/bin/sh\nexit 0\n");
    chmodSync(p, 0o755);
  }

  // Resolve real cat path before prepending shims so passthrough markdown isn't counted as a jenny helper.
  const realCat = spawnSync("which", ["cat"], {
    encoding: "utf8",
  }).stdout.trim();
  const realPath = process.env.PATH ?? "";

  const helpersToTrack = [
    "basename",
    "cut",
    "sed",
    "gsed",
    "grep",
    "ggrep",
    "cat",
    "cp",
    "date",
    "gdate",
    "rev",
    "md5sum",
    "md5",
  ];
  for (const tool of helpersToTrack) {
    const whichRes = spawnSync("which", [tool], {
      env: { ...process.env, PATH: realPath },
      encoding: "utf8",
    });
    if (whichRes.status !== 0) continue;
    const realBin = whichRes.stdout.trim();
    if (!realBin) continue;
    const shimPath = join(shimDir, tool);
    writeFileSync(
      shimPath,
      `#!/bin/sh\nprintf '%s\\n' ${JSON.stringify(tool)} >> ${JSON.stringify(logFile)}\nexec ${JSON.stringify(realBin)} "$@"\n`,
    );
    chmodSync(shimPath, 0o755);
  }

  writeFileSync(
    join(staging, ".blogrc"),
    `export BLOG_HOST=https://example.com
export BLOG_TITLE=Bench
export POSTS_PER_PAGE=1000
export SUPPRESS_UTILS_WARN=1
export DIST=${JSON.stringify(dist)}
export LAYOUT_DIR=${JSON.stringify(layouts)}
export MARKDOWN_COMMAND=${JSON.stringify(realCat)}
`,
  );

  const postCount = 10;
  for (let i = 1; i <= postCount; i++) {
    const day = String(i).padStart(2, "0");
    writeFileSync(
      join(staging, `2026-01-${day} post-${i}.md`),
      `# Post ${i}\n\nBody paragraph for post ${i}.\n`,
    );
  }

  const result = spawnSync(
    join(root, "vendor", "jenny", "bin", "jenny"),
    ["-n"],
    {
      cwd: staging,
      env: {
        ...process.env,
        PATH: `${shimDir}:${realPath}`,
        SUPPRESS_UTILS_WARN: "1",
      },
      encoding: "utf8",
    },
  );

  assert.equal(result.status, 0, `jenny failed: ${result.stderr}`);

  const lines = existsSync(logFile)
    ? readFileSync(logFile, "utf8").trim().split("\n").filter(Boolean)
    : [];
  const counts = {};
  for (const name of lines) {
    counts[name] = (counts[name] ?? 0) + 1;
  }

  const count = (...names) =>
    names.reduce((sum, name) => sum + (counts[name] ?? 0), 0);

  // Per-post helper subprocesses must stay at 3/post (2 checksums + 1 date),
  // with zero per-post calls to sed, grep, cat, cp, cut, or basename.
  assert.equal(
    count("sed", "gsed"),
    0,
    `unexpected sed calls: ${JSON.stringify(counts)}`,
  );
  assert.equal(
    count("grep", "ggrep"),
    0,
    `unexpected grep calls: ${JSON.stringify(counts)}`,
  );
  assert.equal(
    count("cat"),
    0,
    `unexpected cat calls: ${JSON.stringify(counts)}`,
  );
  assert.equal(
    count("cp"),
    0,
    `unexpected cp calls: ${JSON.stringify(counts)}`,
  );
  assert.ok(
    count("cut") <= 2,
    `unexpected cut calls: ${JSON.stringify(counts)}`,
  );
  assert.ok(
    count("basename") <= 1,
    `unexpected basename calls: ${JSON.stringify(counts)}`,
  );
  assert.equal(
    count("md5sum", "md5"),
    postCount * 2,
    `expected 2 checksum calls per post: ${JSON.stringify(counts)}`,
  );
  assert.equal(
    count("date", "gdate"),
    postCount + 1,
    `expected 1 startup date + 1 RFC822 date per post: ${JSON.stringify(counts)}`,
  );
});

test("stage.sh rejects unknown fields, unexpected lists or mappings, invalid year, and missing H1 title", () => {
  const stageScript = join(root, "scripts", "stage.sh");
  /** @type {Array<[string, string, string | undefined, RegExp]>} */
  const cases = [
    [
      "unknown-field",
      `year: 2026
status: shipped
category: software
colour: blue`,
      undefined,
      /unknown frontmatter field 'colour'/,
    ],
    [
      "unexpected-list",
      `year: 2026
status: shipped
category: software
notes:
  - one`,
      undefined,
      /unexpected list under 'notes'/,
    ],
    [
      "unexpected-mapping",
      `year: 2026
status: shipped
category: software
meta:
  author: jenny`,
      undefined,
      /unexpected mapping under 'meta'/,
    ],
    [
      "invalid-year",
      `year: 26
status: shipped
category: software`,
      undefined,
      /missing or invalid 'year'/,
    ],
    [
      "missing-title",
      `year: 2026
status: shipped
category: software`,
      "Just prose with no heading.\n",
      /missing '# Title' line/,
    ],
  ];

  for (const [slug, frontmatter, body, expected] of cases) {
    const content = mkdtempSync(join(tmpdir(), `portfolio-stage-${slug}-`));
    const staging = mkdtempSync(join(tmpdir(), `portfolio-stage-${slug}-out-`));
    const meta = mkdtempSync(join(tmpdir(), `portfolio-stage-${slug}-meta-`));
    writeProject(content, slug, frontmatter, body);

    const result = spawnSync(stageScript, [content, staging, meta, root], {
      cwd: root,
      encoding: "utf8",
    });

    assert.notEqual(result.status, 0, `${slug} must fail staging`);
    assert.match(result.stderr, new RegExp(`${slug}\\.md`));
    assert.match(result.stderr, expected);
  }
});

test("stage.sh fails when the content directory has no markdown projects", () => {
  const emptyContent = mkdtempSync(join(tmpdir(), "portfolio-empty-content-"));
  const staging = mkdtempSync(join(tmpdir(), "portfolio-empty-staging-"));
  const meta = mkdtempSync(join(tmpdir(), "portfolio-empty-meta-"));

  const result = spawnSync(
    join(root, "scripts", "stage.sh"),
    [emptyContent, staging, meta, root],
    { cwd: root, encoding: "utf8" },
  );

  assert.notEqual(
    result.status,
    0,
    "stage.sh must fail on an empty content directory",
  );
  assert.match(result.stderr, /no projects found/);
});

test("build.sh refuses to clean '/' or its own repository root before touching disk", () => {
  const isolatedRoot = mkdtempSync(join(tmpdir(), "portfolio-dist-guard-"));
  cpSync(join(root, "scripts"), join(isolatedRoot, "scripts"), {
    recursive: true,
  });
  const sentinel = join(isolatedRoot, "sentinel.txt");
  writeFileSync(sentinel, "untouched\n");
  const isolatedBuild = join(isolatedRoot, "scripts", "build.sh");

  for (const unsafeDist of ["/", isolatedRoot]) {
    const result = spawnSync(isolatedBuild, [unsafeDist], {
      cwd: isolatedRoot,
      env: { ...process.env, ...FIXTURE_ENV },
      encoding: "utf8",
    });

    assert.notEqual(
      result.status,
      0,
      `build.sh must refuse unsafe dist ${unsafeDist}`,
    );
    assert.match(result.stderr, /refusing to clean/);
  }

  assert.equal(
    existsSync(sentinel),
    true,
    "isolated repository root must remain untouched",
  );
});

test("sitemap.sh fails when SITE_HOST is missing or no indexable routes exist", () => {
  const sitemapScript = join(root, "scripts", "sitemap.sh");

  // 1. Missing SITE_HOST.
  const noHostDist = mkdtempSync(join(tmpdir(), "portfolio-sitemap-nohost-"));
  const noHostMeta = mkdtempSync(join(tmpdir(), "portfolio-sitemap-meta-"));
  const baseEnv = { ...process.env };
  delete baseEnv.SITE_HOST;
  delete baseEnv.BLOG_HOST;

  const noHostResult = spawnSync(sitemapScript, [], {
    cwd: root,
    env: {
      ...baseEnv,
      DIST: noHostDist,
      META_DIR: noHostMeta,
      SITE_ROOT: root,
    },
    encoding: "utf8",
  });
  assert.notEqual(
    noHostResult.status,
    0,
    "sitemap.sh must fail when SITE_HOST is unset",
  );
  assert.match(noHostResult.stderr, /SITE_HOST is required/);
  assert.equal(existsSync(join(noHostDist, "sitemap.xml")), false);
  assert.equal(existsSync(join(noHostDist, "robots.txt")), false);

  // 2. Empty indexable route list (stubbed routes.sh emitting only non-indexable routes).
  const emptyRoutesRoot = mkdtempSync(
    join(tmpdir(), "portfolio-sitemap-empty-root-"),
  );
  mkdirSync(join(emptyRoutesRoot, "scripts"), { recursive: true });
  writeFileSync(
    join(emptyRoutesRoot, "scripts", "routes.sh"),
    `#!/usr/bin/env bash
route_records() {
  printf '/404/\\037false\\n'
}
`,
  );
  const emptyRoutesDist = mkdtempSync(
    join(tmpdir(), "portfolio-sitemap-empty-dist-"),
  );
  const emptyRoutesResult = spawnSync(sitemapScript, [], {
    cwd: root,
    env: {
      ...baseEnv,
      DIST: emptyRoutesDist,
      META_DIR: noHostMeta,
      SITE_ROOT: emptyRoutesRoot,
      SITE_HOST: "https://example.com",
    },
    encoding: "utf8",
  });
  assert.notEqual(
    emptyRoutesResult.status,
    0,
    "sitemap.sh must fail when no indexable routes are emitted",
  );
  assert.match(emptyRoutesResult.stderr, /no routes were emitted/);
  assert.equal(existsSync(join(emptyRoutesDist, "sitemap.xml")), false);
  assert.equal(existsSync(join(emptyRoutesDist, "robots.txt")), false);
});

test("parallel layout rendering emits byte-identical HTML to POST_BUILD_JOBS=1", () => {
  const serialDist = mkdtempSync(join(tmpdir(), "portfolio-serial-dist-"));
  const parallelDist = mkdtempSync(join(tmpdir(), "portfolio-parallel-dist-"));

  build(serialDist, { POST_BUILD_JOBS: "1" });
  build(parallelDist);

  const serialHtml = walk(serialDist)
    .filter((file) => file.endsWith(".html"))
    .map((file) => relative(serialDist, file))
    .sort();
  const parallelHtml = walk(parallelDist)
    .filter((file) => file.endsWith(".html"))
    .map((file) => relative(parallelDist, file))
    .sort();

  assert.deepEqual(parallelHtml, serialHtml);
  for (const rel of serialHtml) {
    assert.deepEqual(
      readFileSync(join(parallelDist, rel)),
      readFileSync(join(serialDist, rel)),
      `${rel} must be byte-identical between POST_BUILD_JOBS=1 and parallel builds`,
    );
  }
  assert.deepEqual(
    readFileSync(join(parallelDist, "sitemap.xml")),
    readFileSync(join(serialDist, "sitemap.xml")),
  );
});

test("a failing layout under parallel execution still exits non-zero and names the file", () => {
  const career = mkdtempSync(join(tmpdir(), "portfolio-parallel-career-typo-"));
  mkdirSync(join(career, "experience"), { recursive: true });
  writeFileSync(
    join(career, "experience", "parallel-typo.md"),
    `---
employer: Captech
location: Richmond, VA
title: Engineer
start: 2020
end: 2021
colour: blue
---
`,
  );
  const dist = mkdtempSync(
    join(tmpdir(), "portfolio-parallel-career-typo-dist-"),
  );

  const result = spawnSync(buildScript, [dist], {
    cwd: root,
    env: {
      ...process.env,
      ...FIXTURE_ENV,
      CAREER_DIR: career,
      POST_BUILD_JOBS: "4",
    },
    encoding: "utf8",
  });

  assert.notEqual(
    result.status,
    0,
    "the build must fail when a layout fails in parallel mode",
  );
  assert.match(result.stderr, /parallel-typo\.md/);
});

test("the build rejects invalid or zero POST_BUILD_JOBS values", () => {
  for (const invalid of ["0", "-1", "abc"]) {
    const dist = mkdtempSync(join(tmpdir(), "portfolio-invalid-jobs-dist-"));
    const result = spawnSync(buildScript, [dist], {
      cwd: root,
      env: {
        ...process.env,
        ...FIXTURE_ENV,
        POST_BUILD_JOBS: invalid,
      },
      encoding: "utf8",
    });

    assert.notEqual(
      result.status,
      0,
      `the build must reject POST_BUILD_JOBS=${JSON.stringify(invalid)}`,
    );
    assert.match(result.stderr, /POST_BUILD_JOBS/);
  }
});
