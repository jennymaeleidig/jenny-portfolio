import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { smokeDist } from "../scripts/smoke-dist.mjs";
import { withTempDir } from "./support/site.mjs";

function writeFile(base, rel, content) {
  const target = join(base, rel);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function validDist(t) {
  const dir = withTempDir(t, "smoke-dist-");
  const routes = [
    ["index.html", "<html><body>home</body></html>"],
    ["work/projects/index.html", "<html><body>projects</body></html>"],
    ["work/career/index.html", "<html><body>career</body></html>"],
    ["about/index.html", "<html><body>about</body></html>"],
    ["now/index.html", "<html><body>now</body></html>"],
    ["projects/demo/index.html", "<html><body>demo</body></html>"],
    ["404.html", "<html><body>not found</body></html>"],
    ["assets/sky-poster.png", "PNGDATA"],
  ];
  for (const [rel, content] of routes) {
    writeFile(dir, rel, content);
  }
  writeFile(
    dir,
    "sitemap.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://example.com/</loc></url>
  <url><loc>https://example.com/work/projects/</loc></url>
  <url><loc>https://example.com/work/career/</loc></url>
  <url><loc>https://example.com/about/</loc></url>
  <url><loc>https://example.com/now/</loc></url>
  <url><loc>https://example.com/projects/demo/</loc></url>
</urlset>
`,
  );
  return dir;
}

test("smokeDist passes on a valid production dist tree", (t) => {
  const dir = validDist(t);
  const result = smokeDist(dir);
  assert.equal(result.ok, true);
  assert.equal(result.sitemapCount, 6);
  assert.deepEqual(result.errors, []);
});

test("smokeDist fails when a required route is missing or empty", (t) => {
  const missingDir = validDist(t);
  rmSync(join(missingDir, "about", "index.html"));
  const missing = smokeDist(missingDir);
  assert.equal(missing.ok, false);
  assert.ok(missing.errors.some((e) => e.includes("/about/")));

  const emptyDir = validDist(t);
  writeFile(emptyDir, "now/index.html", "");
  const empty = smokeDist(emptyDir);
  assert.equal(empty.ok, false);
  assert.ok(empty.errors.some((e) => e.includes("/now/")));
});

test("smokeDist fails when a required asset or 404.html is missing", (t) => {
  const dir = validDist(t);
  rmSync(join(dir, "assets", "sky-poster.png"));
  rmSync(join(dir, "404.html"));
  const result = smokeDist(dir);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.includes("assets/sky-poster.png")));
  assert.ok(result.errors.some((e) => e.includes("404.html")));
});

test("smokeDist fails when dev-only assets/sky-levers.mjs is present", (t) => {
  const dir = validDist(t);
  writeFile(dir, "assets/sky-levers.mjs", "export {};\n");
  const result = smokeDist(dir);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.includes("assets/sky-levers.mjs")));
});

test("smokeDist fails when a sitemap.xml <loc> target is missing or empty", (t) => {
  const missingTargetDir = validDist(t);
  rmSync(join(missingTargetDir, "projects", "demo", "index.html"));
  const missing = smokeDist(missingTargetDir);
  assert.equal(missing.ok, false);
  assert.ok(
    missing.errors.some((e) =>
      e.includes(join("projects", "demo", "index.html")),
    ),
  );

  const emptyTargetDir = validDist(t);
  writeFile(emptyTargetDir, "projects/demo/index.html", "");
  const empty = smokeDist(emptyTargetDir);
  assert.equal(empty.ok, false);
  assert.ok(
    empty.errors.some((e) =>
      e.includes(join("projects", "demo", "index.html")),
    ),
  );
});

test("smokeDist fails when sitemap.xml has no <loc> entries", (t) => {
  const dir = validDist(t);
  writeFile(
    dir,
    "sitemap.xml",
    '<?xml version="1.0" encoding="UTF-8"?><urlset></urlset>\n',
  );
  const result = smokeDist(dir);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.includes("no <loc> entries")));
});
