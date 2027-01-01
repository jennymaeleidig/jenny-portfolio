// Redirect layout: HTML output, meta refresh, canonical, escaping, and guards
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SITE_HOST, root, sharedSite, sitemapLocs } from "./support/site.mjs";

const redirectLayout = join(root, "layouts", "redirect.sh");

function runRedirect(args, env = {}) {
  const baseEnv = { ...process.env };
  delete baseEnv.SITE_HOST;
  delete baseEnv.BLOG_HOST;
  return spawnSync(redirectLayout, args, {
    cwd: root,
    env: { ...baseEnv, SITE_ROOT: root, ...env },
    encoding: "utf8",
  });
}

test("redirect layout emits meta refresh, canonical URL, noindex, and fallback link", () => {
  const result = runRedirect(["/work/", "false", "/work/projects/"], {
    SITE_HOST: "https://example.com/",
  });

  assert.equal(result.status, 0, `redirect.sh failed: ${result.stderr}`);
  const html = result.stdout;
  assert.match(html, /^<!DOCTYPE html>/);
  assert.match(html, /<title>\/work\/ has moved<\/title>/);
  assert.match(
    html,
    /<meta http-equiv="refresh" content="0; url=\/work\/projects\/">/,
  );
  assert.match(
    html,
    /<link rel="canonical" href="https:\/\/example\.com\/work\/projects\/">/,
    "trailing slash on SITE_HOST must be normalized in canonical URL",
  );
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.match(html, /<a href="\/work\/projects\/">Continue<\/a>/);
});

test("redirect layout falls back to BLOG_HOST when SITE_HOST is unset", () => {
  const result = runRedirect(["/old/", "false", "/new/"], {
    BLOG_HOST: "https://blog.example.com/",
  });

  assert.equal(result.status, 0, `redirect.sh failed: ${result.stderr}`);
  assert.match(
    result.stdout,
    /<link rel="canonical" href="https:\/\/blog\.example\.com\/new\/">/,
  );
});

test("redirect layout escapes HTML metacharacters in route, target, and host", () => {
  const result = runRedirect(['/old/"<a>&/', "false", '/new/"<b>&/'], {
    SITE_HOST: 'https://example.com/?q="x"&y=<z>',
  });

  assert.equal(result.status, 0, `redirect.sh failed: ${result.stderr}`);
  const html = result.stdout;
  assert.match(html, /<title>\/old\/&quot;&lt;a&gt;&amp;\/ has moved<\/title>/);
  assert.match(
    html,
    /<meta http-equiv="refresh" content="0; url=\/new\/&quot;&lt;b&gt;&amp;\/">/,
  );
  assert.match(
    html,
    /<link rel="canonical" href="https:\/\/example\.com\/\?q=&quot;x&quot;&amp;y=&lt;z&gt;\/new\/&quot;&lt;b&gt;&amp;\/">/,
  );
  assert.match(html, /<a href="\/new\/&quot;&lt;b&gt;&amp;\/">Continue<\/a>/);
  assert.equal(html.includes("<a>"), false);
  assert.equal(html.includes("<b>"), false);
  assert.equal(html.includes("<z>"), false);
});

test("redirect layout exits non-zero for indexable redirects, missing host, or missing arguments", () => {
  const indexable = runRedirect(["/work/", "true", "/work/projects/"], {
    SITE_HOST: "https://example.com",
  });
  assert.notEqual(indexable.status, 0, "an indexable redirect must fail");
  assert.match(indexable.stderr, /must not be indexable/);

  const noHost = runRedirect(["/work/", "false", "/work/projects/"]);
  assert.notEqual(
    noHost.status,
    0,
    "a redirect without SITE_HOST or BLOG_HOST must fail",
  );
  assert.match(noHost.stderr, /SITE_HOST or BLOG_HOST is required/);

  for (const args of [[], ["/work/"], ["/work/", "false"]]) {
    const missing = runRedirect(args, { SITE_HOST: "https://example.com" });
    assert.notEqual(
      missing.status,
      0,
      `redirect.sh must fail with args ${JSON.stringify(args)}`,
    );
  }
});

test("the built /work/ redirect page forwards to /work/projects/ and stays out of sitemap.xml", async () => {
  const { output } = await sharedSite();
  const html = readFileSync(join(output, "work", "index.html"), "utf8");

  assert.match(html, /<title>\/work\/ has moved<\/title>/);
  assert.match(
    html,
    /<meta http-equiv="refresh" content="0; url=\/work\/projects\/">/,
  );
  assert.match(
    html,
    new RegExp(
      `<link rel="canonical" href="${SITE_HOST.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/work/projects/">`,
    ),
  );
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.equal(
    sitemapLocs(output).includes(`${SITE_HOST}/work/`),
    false,
    "redirect pages must not appear in sitemap.xml",
  );
});
