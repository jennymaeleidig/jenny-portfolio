// Dedicated tests for the vendored Jenny static site generator.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { root } from "./support/site.mjs";

const jennyBin = join(root, "vendor", "jenny", "bin", "jenny");
const defaultLayoutDir = join(
  root,
  "vendor",
  "jenny",
  "share",
  "jenny",
  "layout",
);

function writeExecutable(filePath, content) {
  writeFileSync(filePath, content);
  chmodSync(filePath, 0o755);
}

function createWorkspace(t, options = {}) {
  const work = mkdtempSync(join(tmpdir(), "jenny-test-work-"));
  const dist = mkdtempSync(join(tmpdir(), "jenny-test-dist-"));
  const customTmp = mkdtempSync(join(tmpdir(), "jenny-test-tmp-"));

  t.after(() => {
    rmSync(work, { recursive: true, force: true });
    rmSync(dist, { recursive: true, force: true });
    rmSync(customTmp, { recursive: true, force: true });
  });

  if (!options.skipBlogrc) {
    const blogrcLines = [
      `export BLOG_HOST=${JSON.stringify(options.blogHost ?? "https://example.test")}`,
      `export BLOG_TITLE=${JSON.stringify(options.blogTitle ?? "Test Blog")}`,
      `export POSTS_PER_PAGE=${options.postsPerPage ?? 5}`,
      `export SUPPRESS_UTILS_WARN=1`,
      `export DIST=${JSON.stringify(options.dist ?? dist)}`,
    ];
    if (options.layoutDir) {
      blogrcLines.push(
        `export LAYOUT_DIR=${JSON.stringify(options.layoutDir)}`,
      );
    }
    if (options.markdownCommand !== undefined) {
      blogrcLines.push(
        `export MARKDOWN_COMMAND=${JSON.stringify(options.markdownCommand)}`,
      );
    }
    if (options.staticDirs !== undefined) {
      blogrcLines.push(
        `export STATIC_DIRS=${JSON.stringify(options.staticDirs)}`,
      );
    }
    if (options.extraBlogrc) {
      blogrcLines.push(options.extraBlogrc);
    }
    writeFileSync(join(work, ".blogrc"), `${blogrcLines.join("\n")}\n`);
  }

  function runJenny(args = [], extraEnv = {}) {
    return spawnSync(jennyBin, args, {
      cwd: work,
      env: {
        ...process.env,
        TMPDIR: customTmp,
        SUPPRESS_UTILS_WARN: "1",
        ...extraEnv,
      },
      encoding: "utf8",
    });
  }

  return { work, dist, customTmp, runJenny };
}

function createCustomLayouts(t, overrides = {}) {
  const layoutDir = mkdtempSync(join(tmpdir(), "jenny-test-layout-"));
  t.after(() => {
    rmSync(layoutDir, { recursive: true, force: true });
  });

  const defaults = {
    "post.sh": `#!/usr/bin/env bash
cat <<EOF
<!DOCTYPE html>
<html><head><title>$POST_TITLE</title></head>
<body><article><h1>$POST_TITLE</h1><div class="body">$POST_CONTENTS</div></article></body>
</html>
EOF
`,
    "index.sh": `#!/usr/bin/env bash
echo "<html><body>INDEX $PAGE_NUM $TAGNAME</body></html>"
`,
    "rss2.sh": `#!/usr/bin/env bash
echo "<rss version=\\"2.0\\"><channel><title>$BLOG_TITLE</title></channel></rss>"
`,
  };

  for (const name of ["post.sh", "index.sh", "rss2.sh"]) {
    writeExecutable(join(layoutDir, name), overrides[name] ?? defaults[name]);
  }

  return layoutDir;
}

test("exits non-zero and leaves no output file when MARKDOWN_COMMAND fails", (t) => {
  const { work, dist, customTmp, runJenny } = createWorkspace(t, {
    markdownCommand: "false",
  });
  writeFileSync(
    join(work, "2025-01-01 broken.md"),
    "# Broken Post\n\nBody content.\n",
  );

  const result = runJenny(["-n"]);

  assert.notEqual(
    result.status,
    0,
    "jenny must exit non-zero when MARKDOWN_COMMAND fails",
  );
  assert.match(result.stderr, /markdown command failed/i);
  assert.equal(
    existsSync(join(dist, "post", "broken.html")),
    false,
    "no post HTML may be written when markdown rendering fails",
  );
  assert.deepEqual(
    readdirSync(customTmp),
    [],
    "no temp files may leak after MARKDOWN_COMMAND failure",
  );
});

test("exits non-zero and leaves no partial HTML when post.sh fails", (t) => {
  const layoutDir = createCustomLayouts(t, {
    "post.sh": `#!/usr/bin/env bash
echo "<!DOCTYPE html><html><body>partial post"
exit 1
`,
  });
  const { work, dist, customTmp, runJenny } = createWorkspace(t, {
    layoutDir,
    markdownCommand: "cat",
  });
  writeFileSync(
    join(work, "2025-01-01 partial-post.md"),
    "# Partial Post\n\nSome text.\n",
  );

  const result = runJenny(["-n"]);

  assert.notEqual(
    result.status,
    0,
    "jenny must exit non-zero on post.sh error",
  );
  assert.match(result.stderr, /post\.sh failed/);
  assert.equal(
    existsSync(join(dist, "post", "partial-post.html")),
    false,
    "partial HTML from failing post.sh must not be left behind",
  );
  assert.deepEqual(
    readdirSync(customTmp),
    [],
    "no temp files may leak after post.sh failure",
  );
});

test("exits non-zero and leaves no partial HTML when index.sh fails on main index", (t) => {
  const layoutDir = createCustomLayouts(t, {
    "index.sh": `#!/usr/bin/env bash
echo "<!DOCTYPE html><html><body>partial index"
exit 1
`,
  });
  const { work, dist, customTmp, runJenny } = createWorkspace(t, {
    layoutDir,
    markdownCommand: "cat",
  });
  writeFileSync(join(work, "2025-01-01 hello.md"), "# Hello\n\nBody text.\n");

  const result = runJenny(["-n"]);

  assert.notEqual(
    result.status,
    0,
    "jenny must exit non-zero on index.sh error",
  );
  assert.match(result.stderr, /index\.sh failed/);
  assert.equal(
    existsSync(join(dist, "index.html")),
    false,
    "partial HTML from failing index.sh must not be left behind",
  );
  assert.deepEqual(
    readdirSync(customTmp),
    [],
    "no temp files may leak after index.sh failure",
  );
});

test("exits non-zero and leaves no partial HTML when index.sh fails on a paginated page", (t) => {
  const layoutDir = createCustomLayouts(t, {
    "index.sh": `#!/usr/bin/env bash
echo "<!DOCTYPE html><html><body>partial page"
exit 1
`,
  });
  const { work, dist, customTmp, runJenny } = createWorkspace(t, {
    layoutDir,
    markdownCommand: "cat",
    postsPerPage: 1,
  });
  writeFileSync(join(work, "2025-01-01 one.md"), "# One\n\nBody one.\n");
  writeFileSync(join(work, "2025-01-02 two.md"), "# Two\n\nBody two.\n");

  const result = runJenny(["-n"]);

  assert.notEqual(
    result.status,
    0,
    "jenny must exit non-zero on paginated index.sh error",
  );
  assert.match(result.stderr, /index\.sh failed/);
  assert.equal(
    existsSync(join(dist, "page", "1.html")),
    false,
    "partial HTML from failing paginated index.sh must not be left behind",
  );
  assert.deepEqual(readdirSync(customTmp), []);
});

test("exits non-zero and leaves no partial XML when rss2.sh fails", (t) => {
  const layoutDir = createCustomLayouts(t, {
    "rss2.sh": `#!/usr/bin/env bash
echo "<rss version=\\"2.0\\"><channel>partial"
exit 1
`,
  });
  const { work, dist, customTmp, runJenny } = createWorkspace(t, {
    layoutDir,
    markdownCommand: "cat",
  });
  writeFileSync(join(work, "2025-01-01 hello.md"), "# Hello\n\nBody text.\n");

  const result = runJenny(["-n"]);

  assert.notEqual(
    result.status,
    0,
    "jenny must exit non-zero on rss2.sh error",
  );
  assert.match(result.stderr, /rss2\.sh failed/);
  assert.equal(
    existsSync(join(dist, "feed.xml")),
    false,
    "partial XML from failing rss2.sh must not be left behind",
  );
  assert.deepEqual(
    readdirSync(customTmp),
    [],
    "no temp files may leak after rss2.sh failure",
  );
});

test("exits non-zero when post_hook fails", (t) => {
  const layoutDir = createCustomLayouts(t);
  const { work, customTmp, runJenny } = createWorkspace(t, {
    layoutDir,
    markdownCommand: "cat",
    extraBlogrc: `function post_hook() {
  echo "post_hook exploded" >&2
  return 7
}`,
  });
  writeFileSync(join(work, "2025-01-01 hello.md"), "# Hello\n\nBody.\n");

  const result = runJenny(["-n"]);

  assert.equal(
    result.status,
    7,
    "jenny must propagate post_hook's non-zero exit code",
  );
  assert.match(result.stderr, /post_hook exploded/);
  assert.deepEqual(readdirSync(customTmp), []);
});

test("exits non-zero when STATIC_DIRS copy fails", (t) => {
  const { work, customTmp, runJenny } = createWorkspace(t, {
    markdownCommand: "cat",
    staticDirs: "missing-static-directory",
  });
  writeFileSync(join(work, "2025-01-01 hello.md"), "# Hello\n\nBody.\n");

  const result = runJenny(["-n"]);

  assert.notEqual(
    result.status,
    0,
    "jenny must exit non-zero when STATIC_DIRS copy fails",
  );
  assert.deepEqual(readdirSync(customTmp), []);
});

test("skips unchanged posts via .bloglock, re-renders modified posts, and forces re-render with -n", (t) => {
  const renderLogDir = mkdtempSync(join(tmpdir(), "jenny-test-log-"));
  t.after(() => rmSync(renderLogDir, { recursive: true, force: true }));
  const renderLog = join(renderLogDir, "renders.log");

  const layoutDir = createCustomLayouts(t, {
    "post.sh": `#!/usr/bin/env bash
printf '%s\\n' "$POST_URL" >> ${JSON.stringify(renderLog)}
printf '<html><title>%s</title><body>%s</body></html>\\n' "$POST_TITLE" "$POST_CONTENTS"
`,
  });
  const { work, dist, runJenny } = createWorkspace(t, {
    layoutDir,
    markdownCommand: "cat",
  });
  writeFileSync(
    join(work, "2025-01-01 alpha.md"),
    "# Alpha\n\nInitial alpha body.\n",
  );
  writeFileSync(
    join(work, "2025-01-02 beta.md"),
    "# Beta\n\nInitial beta body.\n",
  );

  // First run: renders both posts.
  const run1 = runJenny([]);
  assert.equal(run1.status, 0, `first run failed: ${run1.stderr}`);
  assert.deepEqual(readFileSync(renderLog, "utf8").trim().split("\n"), [
    "/post/alpha.html",
    "/post/beta.html",
  ]);

  // Second run without -n: unchanged posts must be skipped.
  const run2 = runJenny([]);
  assert.equal(run2.status, 0, `second run failed: ${run2.stderr}`);
  assert.deepEqual(
    readFileSync(renderLog, "utf8").trim().split("\n"),
    ["/post/alpha.html", "/post/beta.html"],
    "unchanged posts must not be re-rendered on second run without -n",
  );

  // Modify alpha.md: only alpha must be re-rendered.
  writeFileSync(
    join(work, "2025-01-01 alpha.md"),
    "# Alpha\n\nUpdated alpha body.\n",
  );
  const run3 = runJenny([]);
  assert.equal(run3.status, 0, `third run failed: ${run3.stderr}`);
  assert.deepEqual(
    readFileSync(renderLog, "utf8").trim().split("\n"),
    ["/post/alpha.html", "/post/beta.html", "/post/alpha.html"],
    "modifying one post must re-render only that post",
  );
  assert.match(
    readFileSync(join(dist, "post", "alpha.html"), "utf8"),
    /Updated alpha body/,
  );

  // Run with -n: both posts must be re-rendered even though unchanged.
  const run4 = runJenny(["-n"]);
  assert.equal(run4.status, 0, `forced run failed: ${run4.stderr}`);
  assert.deepEqual(
    readFileSync(renderLog, "utf8").trim().split("\n"),
    [
      "/post/alpha.html",
      "/post/beta.html",
      "/post/alpha.html",
      "/post/alpha.html",
      "/post/beta.html",
    ],
    "passing -n must force re-rendering of all posts",
  );
});

test("cleans up mktemp entries on success and failure while preserving unrelated /tmp/jenny* files", (t) => {
  const sentinelPath = join(
    "/tmp",
    `jenny-unrelated-${process.pid}-${Date.now()}`,
  );
  writeFileSync(sentinelPath, "do not delete\n");
  t.after(() => rmSync(sentinelPath, { force: true }));

  const { work, customTmp, runJenny } = createWorkspace(t, {
    markdownCommand: "cat",
  });
  writeFileSync(join(work, "2025-01-01 hello.md"), "# Hello\n\nBody.\n");

  const okRun = runJenny(["-n"]);
  assert.equal(okRun.status, 0, `jenny failed: ${okRun.stderr}`);
  assert.deepEqual(
    readdirSync(customTmp),
    [],
    "TMPDIR must be empty after a successful jenny run",
  );
  assert.equal(
    existsSync(sentinelPath),
    true,
    "unrelated /tmp/jenny* file must not be deleted",
  );
  assert.equal(readFileSync(sentinelPath, "utf8"), "do not delete\n");

  const failRun = runJenny(["-n", "-m", "false"]);
  assert.notEqual(failRun.status, 0);
  assert.deepEqual(
    readdirSync(customTmp),
    [],
    "TMPDIR must be empty after a failed jenny run",
  );
  assert.equal(
    existsSync(sentinelPath),
    true,
    "unrelated /tmp/jenny* file must remain intact after a failed run",
  );
});

test("fails when .blogrc is missing and honors CLI flags -d, -l, -p, -m, -n, and -c", (t) => {
  // Missing .blogrc must exit non-zero and still clean up temp files.
  const noRc = createWorkspace(t, { skipBlogrc: true });
  const missingResult = noRc.runJenny([]);
  assert.notEqual(missingResult.status, 0);
  assert.deepEqual(readdirSync(noRc.customTmp), []);

  // CLI flag overrides: -d, -l, -p, -m, -c, -n.
  const overrideDist = mkdtempSync(join(tmpdir(), "jenny-test-override-dist-"));
  const customMdDir = mkdtempSync(join(tmpdir(), "jenny-test-md-"));
  t.after(() => {
    rmSync(overrideDist, { recursive: true, force: true });
    rmSync(customMdDir, { recursive: true, force: true });
  });

  const staleFile = join(overrideDist, "stale-artifact.txt");
  writeFileSync(staleFile, "stale\n");

  const customMd = join(customMdDir, "md.sh");
  writeExecutable(
    customMd,
    `#!/usr/bin/env bash
printf '<div class="custom-md">%s</div>\\n' "$(cat "$1")"
`,
  );

  const customLayouts = createCustomLayouts(t, {
    "post.sh": `#!/usr/bin/env bash
printf 'CUSTOM_LAYOUT:%s:%s\\n' "$POST_TITLE" "$POST_CONTENTS"
`,
  });

  const { work, dist, runJenny } = createWorkspace(t, {
    layoutDir: defaultLayoutDir,
    postsPerPage: 10,
    markdownCommand: "false",
  });
  writeFileSync(join(work, "2025-01-01 first.md"), "# First\n\nAlpha.\n");
  writeFileSync(join(work, "2025-01-02 second.md"), "# Second\n\nBeta.\n");

  const result = runJenny([
    "-d",
    overrideDist,
    "-l",
    customLayouts,
    "-p",
    "1",
    "-m",
    customMd,
    "-c",
    "-n",
  ]);

  assert.equal(result.status, 0, `CLI override run failed: ${result.stderr}`);
  assert.equal(
    existsSync(staleFile),
    false,
    "-c must clean stale files in the build directory",
  );
  assert.equal(
    existsSync(join(dist, "index.html")),
    false,
    "-d must redirect output away from .blogrc DIST",
  );
  const renderedFirst = readFileSync(
    join(overrideDist, "post", "first.html"),
    "utf8",
  );
  assert.match(renderedFirst, /^CUSTOM_LAYOUT:First:/);
  assert.match(renderedFirst, /<div class="custom-md">/);
  assert.equal(
    existsSync(join(overrideDist, "page", "1.html")),
    true,
    "-p 1 must paginate 2 posts into page/1.html and index.html",
  );
  assert.equal(existsSync(join(overrideDist, "index.html")), true);
});

test("filters out draft and scheduled future posts while rendering published posts", (t) => {
  const { work, dist, runJenny } = createWorkspace(t, {
    markdownCommand: "cat",
  });
  writeFileSync(
    join(work, "unfinished-draft.md"),
    "# Unfinished Draft\n\nShould not publish.\n",
  );
  writeFileSync(
    join(work, "2099-12-31 future-post.md"),
    "# Future Post\n\nScheduled for later.\n",
  );
  writeFileSync(
    join(work, "2025-02-10 published-post.md"),
    "# Published Post\n\nVisible now.\n",
  );

  const result = runJenny(["-n"]);

  assert.equal(result.status, 0, `jenny failed: ${result.stderr}`);
  assert.deepEqual(readdirSync(join(dist, "post")), ["published-post.html"]);

  const indexHtml = readFileSync(join(dist, "index.html"), "utf8");
  assert.match(indexHtml, /Published Post/);
  assert.doesNotMatch(indexHtml, /Unfinished Draft/);
  assert.doesNotMatch(indexHtml, /Future Post/);

  const feedXml = readFileSync(join(dist, "feed.xml"), "utf8");
  assert.match(feedXml, /Published Post/);
  assert.doesNotMatch(feedXml, /Unfinished Draft/);
  assert.doesNotMatch(feedXml, /Future Post/);
});

test("deduplicates slugs when multiple posts share the same filename slug", (t) => {
  const { work, dist, runJenny } = createWorkspace(t, {
    markdownCommand: "cat",
  });
  writeFileSync(
    join(work, "2025-01-01 same-slug.md"),
    "# First Same\n\nFirst body.\n",
  );
  writeFileSync(
    join(work, "2025-01-02 same-slug.md"),
    "# Second Same\n\nSecond body.\n",
  );
  writeFileSync(
    join(work, "2025-01-03 same-slug.md"),
    "# Third Same\n\nThird body.\n",
  );

  const result = runJenny(["-n"]);

  assert.equal(result.status, 0, `jenny failed: ${result.stderr}`);
  assert.deepEqual(readdirSync(join(dist, "post")).sort(), [
    "same-slug-2.html",
    "same-slug-3.html",
    "same-slug.html",
  ]);
  assert.match(
    readFileSync(join(dist, "post", "same-slug.html"), "utf8"),
    /First body/,
  );
  assert.match(
    readFileSync(join(dist, "post", "same-slug-2.html"), "utf8"),
    /Second body/,
  );
  assert.match(
    readFileSync(join(dist, "post", "same-slug-3.html"), "utf8"),
    /Third body/,
  );
});

test("paginates posts across index.html and page/*.html", (t) => {
  const { work, dist, runJenny } = createWorkspace(t, {
    postsPerPage: 2,
    markdownCommand: "cat",
  });
  for (let i = 1; i <= 5; i++) {
    writeFileSync(
      join(work, `2025-01-0${i} post-${i}.md`),
      `# Post ${i}\n\nBody ${i}.\n`,
    );
  }

  const result = runJenny(["-n"]);

  assert.equal(result.status, 0, `jenny failed: ${result.stderr}`);
  assert.deepEqual(readdirSync(join(dist, "page")).sort(), [
    "1.html",
    "2.html",
  ]);

  const mainIndex = readFileSync(join(dist, "index.html"), "utf8");
  const page1 = readFileSync(join(dist, "page", "1.html"), "utf8");
  const page2 = readFileSync(join(dist, "page", "2.html"), "utf8");

  assert.match(mainIndex, /Post 5/);
  assert.match(mainIndex, /OLDER/);
  assert.match(page1, /Post 1/);
  assert.match(page1, /Post 2/);
  assert.match(page1, /NEWER/);
  assert.match(page2, /Post 3/);
  assert.match(page2, /Post 4/);
  assert.match(page2, /OLDER/);
  assert.match(page2, /NEWER/);
});

test("generates tag indexes and strips the tags line from rendered post content", (t) => {
  const { work, dist, runJenny } = createWorkspace(t, {
    markdownCommand: "cat",
  });
  writeFileSync(
    join(work, "2025-01-01 tagged-one.md"),
    "# Tagged One\n\ntags: alpha beta\n\nBody for one.\n",
  );
  writeFileSync(
    join(work, "2025-01-02 tagged-two.md"),
    "# Tagged Two\n\ntags: beta\n\nBody for two.\n",
  );

  const result = runJenny(["-n"]);

  assert.equal(result.status, 0, `jenny failed: ${result.stderr}`);
  assert.equal(existsSync(join(dist, "tag", "alpha", "index.html")), true);
  assert.equal(existsSync(join(dist, "tag", "alpha", "feed.xml")), true);
  assert.equal(existsSync(join(dist, "tag", "beta", "index.html")), true);
  assert.equal(existsSync(join(dist, "tag", "beta", "feed.xml")), true);

  const alphaIndex = readFileSync(
    join(dist, "tag", "alpha", "index.html"),
    "utf8",
  );
  assert.match(alphaIndex, /Tagged One/);
  assert.doesNotMatch(alphaIndex, /Tagged Two/);

  const betaIndex = readFileSync(
    join(dist, "tag", "beta", "index.html"),
    "utf8",
  );
  assert.match(betaIndex, /Tagged One/);
  assert.match(betaIndex, /Tagged Two/);

  const renderedOne = readFileSync(
    join(dist, "post", "tagged-one.html"),
    "utf8",
  );
  assert.doesNotMatch(
    renderedOne,
    /tags: alpha beta/,
    "raw tags: line must be stripped from rendered post contents",
  );
});

test("generates RSS 2.0 feed.xml with channel metadata and post items", (t) => {
  const { work, dist, runJenny } = createWorkspace(t, {
    blogHost: "https://rss.example.test",
    blogTitle: "RSS Test Blog",
    markdownCommand: "cat",
  });
  writeFileSync(
    join(work, "2025-03-15 rss-entry.md"),
    "# RSS Entry Title\n\nFeed body.\n",
  );

  const result = runJenny(["-n"]);

  assert.equal(result.status, 0, `jenny failed: ${result.stderr}`);
  const feedXml = readFileSync(join(dist, "feed.xml"), "utf8");
  assert.match(feedXml, /<\?xml version="1\.0" \?>/);
  assert.match(feedXml, /<rss version="2\.0">/);
  assert.match(feedXml, /<title>RSS Test Blog<\/title>/);
  assert.match(feedXml, /<link>https:\/\/rss\.example\.test<\/link>/);
  assert.match(feedXml, /<title>RSS Entry Title<\/title>/);
  assert.match(
    feedXml,
    /<link>https:\/\/rss\.example\.test\/post\/rss-entry\.html<\/link>/,
  );
  assert.match(feedXml, /<pubDate>.*2025.*<\/pubDate>/);
});
