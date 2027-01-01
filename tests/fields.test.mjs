// Project fields: links, tags, covers and status
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildFixture, root, writeProject } from "./support/site.mjs";

test("the build refuses the old links mapping and points at the new form", () => {
  const content = mkdtempSync(join(tmpdir(), "portfolio-old-links-"));
  const dist = mkdtempSync(join(tmpdir(), "portfolio-old-links-dist-"));
  writeProject(
    content,
    "old-links",
    `year: 2026
status: active
category: software
links:
  Repo: https://example.com/repo`,
  );

  const result = buildFixture(content, dist);

  assert.notEqual(result.status, 0, "the build must fail");
  assert.match(result.stderr, /old-links\.md/);
  assert.match(result.stderr, /links are a list of title\/url records now/);
  assert.match(result.stderr, /docs\/project\.md/);
});

test("the build refuses a link without a valid title or http url", () => {
  /** @type {Array<[string, string, RegExp]>} */
  const cases = [
    ["no-url", "  - title: 'Repo'", /cannot parse frontmatter line/],
    [
      "bad-url",
      "  - title: 'Repo'\n    url: 'ftp://example.com/repo'",
      /link 'Repo' must be an http\(s\) URL/,
    ],
    [
      "empty-title",
      "  - title: ''\n    url: 'https://example.com/repo'",
      /cannot parse frontmatter line/,
    ],
    [
      "unquoted-title",
      "  - title: Repo\n    url: 'https://example.com/repo'",
      /cannot parse frontmatter line/,
    ],
    [
      "tab-title",
      "  - title: 'two\twords'\n    url: 'https://example.com/repo'",
      /cannot parse frontmatter line/,
    ],
  ];

  for (const [slug, links, expected] of cases) {
    const content = mkdtempSync(join(tmpdir(), `portfolio-${slug}-`));
    const dist = mkdtempSync(join(tmpdir(), `portfolio-${slug}-dist-`));
    writeProject(
      content,
      slug,
      `year: 2026
status: active
category: software
links:
${links}`,
    );

    const result = buildFixture(content, dist);

    assert.notEqual(result.status, 0, `${slug} must fail`);
    assert.match(
      result.stderr,
      new RegExp(`${slug}\\.md`),
      `${slug} names the file`,
    );
    assert.match(result.stderr, expected, slug);
  }
});

test("the build accepts a formatter's double-quoted links", () => {
  const content = mkdtempSync(join(tmpdir(), "portfolio-double-links-"));
  const dist = mkdtempSync(join(tmpdir(), "portfolio-double-links-dist-"));
  writeProject(
    content,
    "double-links",
    `year: 2026
status: shipped
category: software
links:
  - title: "Alan Zucconi's Journey"
    url: "https://example.com/alan"
  - title: "Jenny's \\"Final\\" Cut"
    url: "https://example.com/final"`,
  );

  buildFixture(content, dist);

  const page = readFileSync(
    join(dist, "projects", "double-links", "index.html"),
    "utf8",
  );
  assert.match(page, /Alan Zucconi's Journey/);
  assert.match(page, /Jenny's &quot;Final&quot; Cut/);
});

test("a project marked wip says so on its page", () => {
  const content = mkdtempSync(join(tmpdir(), "portfolio-wip-"));
  const dist = mkdtempSync(join(tmpdir(), "portfolio-wip-dist-"));
  writeProject(
    content,
    "half-built",
    `year: 2026
status: wip
category: games`,
  );

  buildFixture(content, dist);

  const page = readFileSync(
    join(dist, "projects", "half-built", "index.html"),
    "utf8",
  );
  assert.match(page, /work in progress/i);
  assert.doesNotMatch(page, />wip</i);
});

test("tags render on the project page", () => {
  const content = mkdtempSync(join(tmpdir(), "portfolio-tags-"));
  const dist = mkdtempSync(join(tmpdir(), "portfolio-tags-dist-"));
  writeProject(
    content,
    "tagged",
    `year: 2026
status: shipped
category: software
tags: [agents, terminal]`,
  );

  buildFixture(content, dist);

  const page = readFileSync(
    join(dist, "projects", "tagged", "index.html"),
    "utf8",
  );
  const tags = page.match(/<ul class="tags"[^>]*>([\s\S]*?)<\/ul>/);
  assert.ok(tags, "the project page carries a tag list");
  assert.match(tags[1], /<li>agents<\/li>/);
  assert.match(tags[1], /<li>terminal<\/li>/);
});

test("a cover renders when declared, and absent covers leave no image", () => {
  const content = mkdtempSync(join(tmpdir(), "portfolio-cover-"));
  const dist = mkdtempSync(join(tmpdir(), "portfolio-cover-dist-"));
  writeProject(
    content,
    "covered",
    `year: 2026
status: shipped
category: software
cover: /assets/sky-poster.svg`,
  );
  writeProject(
    content,
    "uncovered",
    `year: 2026
status: shipped
category: software`,
  );

  buildFixture(content, dist);

  const covered = readFileSync(
    join(dist, "projects", "covered", "index.html"),
    "utf8",
  );
  const uncovered = readFileSync(
    join(dist, "projects", "uncovered", "index.html"),
    "utf8",
  );
  const article = (page) =>
    page.match(/<article[^>]*>([\s\S]*?)<\/article>/)?.[1] ?? "";

  assert.match(article(covered), /<img[^>]+src="\/assets\/sky-poster\.svg"/);
  assert.doesNotMatch(article(uncovered), /<img\b/);
});

test("the build fails, naming the file, when a declared cover is missing", () => {
  const content = mkdtempSync(join(tmpdir(), "portfolio-cover-missing-"));
  const dist = mkdtempSync(join(tmpdir(), "portfolio-cover-missing-dist-"));
  writeProject(
    content,
    "broken-cover",
    `year: 2026
status: shipped
category: software
cover: /assets/covers/does-not-exist.png`,
  );

  const result = buildFixture(content, dist);

  assert.notEqual(result.status, 0, "the build must fail");
  assert.match(result.stderr, /broken-cover\.md/);
  assert.match(result.stderr, /does-not-exist\.png/);
});

test("cover img emits intrinsic width, height, fetchpriority, and decoding", () => {
  const content = mkdtempSync(join(tmpdir(), "portfolio-cover-attrs-"));
  const dist = mkdtempSync(join(tmpdir(), "portfolio-cover-attrs-dist-"));
  writeProject(
    content,
    "svg-covered",
    `year: 2026
status: shipped
category: software
cover: /assets/sky-poster.svg`,
  );
  writeProject(
    content,
    "webp-covered",
    `year: 2026
status: shipped
category: software
cover: /assets/projects/broadcast/cover.webp`,
  );

  const result = buildFixture(content, dist);
  assert.equal(result.status, 0, `build must succeed: ${result.stderr}`);

  const svgPage = readFileSync(
    join(dist, "projects", "svg-covered", "index.html"),
    "utf8",
  );
  const webpPage = readFileSync(
    join(dist, "projects", "webp-covered", "index.html"),
    "utf8",
  );

  assert.match(
    svgPage,
    /<figure class="cover"><img src="\/assets\/sky-poster\.svg" alt="svg-covered cover" width="1440" height="900" fetchpriority="high" decoding="async"><\/figure>/,
  );
  assert.match(
    webpPage,
    /<figure class="cover"><img src="\/assets\/projects\/broadcast\/cover\.webp" alt="webp-covered cover" width="956" height="538" fetchpriority="high" decoding="async"><\/figure>/,
  );
});

test("the build fails, naming the file, when a cover has unreadable image headers", () => {
  const content = mkdtempSync(join(tmpdir(), "portfolio-cover-invalid-"));
  const dist = mkdtempSync(join(tmpdir(), "portfolio-cover-invalid-dist-"));
  writeProject(
    content,
    "not-an-image",
    `year: 2026
status: shipped
category: software
cover: /assets/site.css`,
  );

  const result = buildFixture(content, dist);

  assert.notEqual(result.status, 0, "the build must fail");
  assert.match(result.stderr, /not-an-image\.md/);
  assert.match(result.stderr, /cannot read image dimensions/);
});

test("image_dimensions extracts width and height from PNG, JPEG, WebP, and SVG headers", () => {
  const dir = mkdtempSync(join(tmpdir(), "portfolio-img-dims-"));

  // Minimal PNG header (320x240)
  const png = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0);
  png.writeUInt32BE(13, 8);
  png.write("IHDR", 12, "ascii");
  png.writeUInt32BE(320, 16);
  png.writeUInt32BE(240, 20);
  writeFileSync(join(dir, "sample.png"), png);

  // Minimal JPEG header with APP0 + SOF0 (640x480)
  const jpg = Buffer.from([
    0xff,
    0xd8, // SOI
    0xff,
    0xe0,
    0x00,
    0x06,
    0x4a,
    0x46,
    0x49,
    0x46, // APP0 (len 6)
    0xff,
    0xc0,
    0x00,
    0x0b, // SOF0 (len 11)
    0x08, // precision
    0x01,
    0xe0, // height = 480
    0x02,
    0x80, // width = 640
    0x01,
    0x01,
    0x11,
    0x00,
    0xff,
    0xd9, // EOI
  ]);
  writeFileSync(join(dir, "sample.jpg"), jpg);

  // Minimal WebP VP8 (lossy, 800x600)
  const vp8 = Buffer.alloc(30);
  vp8.write("RIFF", 0, "ascii");
  vp8.writeUInt32LE(22, 4);
  vp8.write("WEBP", 8, "ascii");
  vp8.write("VP8 ", 12, "ascii");
  vp8.writeUInt32LE(10, 16);
  vp8[23] = 0x9d;
  vp8[24] = 0x01;
  vp8[25] = 0x2a;
  vp8.writeUInt16LE(800, 26);
  vp8.writeUInt16LE(600, 28);
  writeFileSync(join(dir, "lossy.webp"), vp8);

  // Minimal WebP VP8L (lossless, 512x384)
  const vp8l = Buffer.alloc(25);
  vp8l.write("RIFF", 0, "ascii");
  vp8l.writeUInt32LE(17, 4);
  vp8l.write("WEBP", 8, "ascii");
  vp8l.write("VP8L", 12, "ascii");
  vp8l.writeUInt32LE(5, 16);
  vp8l[20] = 0x2f;
  const bits = ((512 - 1) & 0x3fff) | (((384 - 1) & 0x3fff) << 14);
  vp8l.writeUInt32LE(bits >>> 0, 21);
  writeFileSync(join(dir, "lossless.webp"), vp8l);

  // Minimal WebP VP8X (extended, 1344x756)
  const vp8x = Buffer.alloc(30);
  vp8x.write("RIFF", 0, "ascii");
  vp8x.writeUInt32LE(22, 4);
  vp8x.write("WEBP", 8, "ascii");
  vp8x.write("VP8X", 12, "ascii");
  vp8x.writeUInt32LE(10, 16);
  const wMinus1 = 1344 - 1;
  const hMinus1 = 756 - 1;
  vp8x[24] = wMinus1 & 0xff;
  vp8x[25] = (wMinus1 >> 8) & 0xff;
  vp8x[26] = (wMinus1 >> 16) & 0xff;
  vp8x[27] = hMinus1 & 0xff;
  vp8x[28] = (hMinus1 >> 8) & 0xff;
  vp8x[29] = (hMinus1 >> 16) & 0xff;
  writeFileSync(join(dir, "extended.webp"), vp8x);

  // SVG with explicit px dimensions and child element
  writeFileSync(
    join(dir, "explicit.svg"),
    `<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"\n  width="960px" height="540px">\n  <rect width="10" height="10"/>\n</svg>\n`,
  );

  // SVG with percentage width/height falling back to viewBox
  writeFileSync(
    join(dir, "viewbox.svg"),
    `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 720 450"></svg>\n`,
  );

  // Invalid non-image file
  writeFileSync(join(dir, "invalid.txt"), "not an image\n");

  const readDims = (filename) =>
    spawnSync(
      "bash",
      [
        "-c",
        'set -euo pipefail; source "$1"; image_dimensions "$2"',
        "_",
        join(root, "scripts", "image.sh"),
        join(dir, filename),
      ],
      { encoding: "utf8" },
    );

  for (const [filename, expected] of [
    ["sample.png", "320 240"],
    ["sample.jpg", "640 480"],
    ["lossy.webp", "800 600"],
    ["lossless.webp", "512 384"],
    ["extended.webp", "1344 756"],
    ["explicit.svg", "960 540"],
    ["viewbox.svg", "720 450"],
  ]) {
    const res = readDims(filename);
    assert.equal(res.status, 0, `${filename} should parse: ${res.stderr}`);
    assert.equal(res.stdout.trim(), expected, filename);
  }

  const invalid = readDims("invalid.txt");
  assert.notEqual(invalid.status, 0, "non-image file must fail");
});

test("the build rejects empty tags, invalid order, invalid featured, and relative cover paths", () => {
  /** @type {Array<[string, string, RegExp]>} */
  const cases = [
    [
      "empty-tag",
      `year: 2026
status: shipped
category: software
tags:
  - ""`,
      /empty tag in 'tags'/,
    ],
    [
      "negative-order",
      `year: 2026
status: shipped
category: software
order: -1`,
      /'order' must be a whole number/,
    ],
    [
      "decimal-order",
      `year: 2026
status: shipped
category: software
order: 1.5`,
      /'order' must be a whole number/,
    ],
    [
      "word-order",
      `year: 2026
status: shipped
category: software
order: first`,
      /'order' must be a whole number/,
    ],
    [
      "bad-featured",
      `year: 2026
status: shipped
category: software
featured: yes`,
      /'featured' must be true or false/,
    ],
    [
      "relative-cover",
      `year: 2026
status: shipped
category: software
cover: assets/sky-poster.svg`,
      /'cover' must be an existing file inside \/assets\/: assets\/sky-poster\.svg/,
    ],
  ];

  for (const [slug, frontmatter, expected] of cases) {
    const content = mkdtempSync(join(tmpdir(), `portfolio-${slug}-`));
    const dist = mkdtempSync(join(tmpdir(), `portfolio-${slug}-dist-`));
    writeProject(content, slug, frontmatter);

    const result = buildFixture(content, dist);

    assert.notEqual(result.status, 0, `${slug} must fail`);
    assert.match(
      result.stderr,
      new RegExp(`${slug}\\.md`),
      `${slug} must name the file`,
    );
    assert.match(result.stderr, expected, slug);
  }
});

test("the build enforces article publication rules", () => {
  /** @type {Array<[string, string, RegExp]>} */
  const cases = [
    [
      "article-no-pub",
      `year: 2026
status: shipped
category: articles`,
      /articles need a 'publication' link/,
    ],
    [
      "article-bad-pub",
      `year: 2026
status: shipped
category: articles
publication: ftp://example.com/article`,
      /'publication' must be an http\(s\) URL/,
    ],
    [
      "project-with-pub",
      `year: 2026
status: shipped
category: software
publication: https://example.com/article`,
      /'publication' is for articles; give this project a link instead/,
    ],
  ];

  for (const [slug, frontmatter, expected] of cases) {
    const content = mkdtempSync(join(tmpdir(), `portfolio-${slug}-`));
    const dist = mkdtempSync(join(tmpdir(), `portfolio-${slug}-dist-`));
    writeProject(content, slug, frontmatter);

    const result = buildFixture(content, dist);

    assert.notEqual(result.status, 0, `${slug} must fail`);
    assert.match(
      result.stderr,
      new RegExp(`${slug}\\.md`),
      `${slug} must name the file`,
    );
    assert.match(result.stderr, expected, slug);
  }
});
