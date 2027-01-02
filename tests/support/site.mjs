import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

import { POSTER, posterHash } from "../../scripts/sky-poster.mjs";

export const root = resolve(import.meta.dirname, "..", "..");
export const buildScript = join(root, "scripts", "build.sh");

const SKY_TOKENS = ["sky-1", "sky-2", "sky-3", "sky-4"];
export const TOKENS = [
  "paper",
  "ink",
  "accent",
  "accent-bright",
  ...SKY_TOKENS,
];

// The palette strip omits paper: it is the sheet behind the squares, not one
// of the colours the strip shows.
export const NOTCH_TOKENS = ["ink", "accent", "accent-bright", ...SKY_TOKENS];

// The build reads one site, and the tests read a fixture site rather than the
// real content: what a test asserts never depends on what Jenny has written
// this week. Each test that cares writes its own projects into a temp
// directory and passes them as CONTENT_DIR.
const fixtureSite = join(root, "tests", "fixtures", "site");
export const FIXTURE_ENV = {
  CONTENT_DIR: join(fixtureSite, "projects"),
  CAREER_DIR: join(fixtureSite, "career"),
  IDENTITY_FILE: join(fixtureSite, "identity.sh"),
  ABOUT_FILE: join(fixtureSite, "about.md"),
  NOW_FILE: join(fixtureSite, "now.md"),
};

export function build(dist, env = {}) {
  return execFileSync(buildScript, [dist], {
    cwd: root,
    env: { ...process.env, ...FIXTURE_ENV, ...env },
    encoding: "utf8",
    stdio: "pipe",
  });
}

// Only negative tests that inspect exit codes and stderr should call
// buildFixture: it runs spawnSync and returns the raw result without throwing.
// Positive fixture tests should call build(dist, { CONTENT_DIR: content }) so
// non-zero exits fail immediately with status and stderr.
export function buildFixture(content, dist) {
  return spawnSync(buildScript, [dist], {
    cwd: root,
    env: { ...process.env, ...FIXTURE_ENV, CONTENT_DIR: content },
    encoding: "utf8",
  });
}

export function withTempDir(t, prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export function writeProject(content, slug, frontmatter, body) {
  writeFileSync(
    join(content, `${slug}.md`),
    `---\n${frontmatter.trim()}\n---\n${body ?? `# ${slug}\n\nProse for ${slug}.\n`}`,
  );
}

export function catalogueRows(html) {
  const table =
    html.match(/<table class="catalogue"[\s\S]*?<\/table>/)?.[0] ?? "";
  return [...table.matchAll(/<tr>([\s\S]*?)<\/tr>/g)]
    .map(([, row]) => row.match(/<a href="([^"]+)"/)?.[1])
    .filter(Boolean);
}

export function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function tabBar(html) {
  return (
    html.match(
      /<nav class="tab-bar" aria-label="Work sections">([\s\S]*?)<\/nav>/,
    )?.[1] ?? ""
  );
}

export function currentTabs(html) {
  return [
    ...tabBar(html).matchAll(/<a href="([^"]+)"[^>]*aria-current="page"/g),
  ].map(([, href]) => href);
}

export function currentNavLinks(html) {
  const nav =
    html.match(/<nav aria-label="Primary">([\s\S]*?)<\/nav>/)?.[1] ?? "";
  return [...nav.matchAll(/<a href="([^"]+)"[^>]*aria-current="page"/g)].map(
    ([, href]) => href,
  );
}

export const CAREER_SECTIONS = [
  "experience",
  "volunteering",
  "education",
  "skills",
];

function filters(html) {
  return (
    html.match(
      /<nav aria-label="(?:Categories|Career sections)">([\s\S]*?)<\/nav>/,
    )?.[1] ?? ""
  );
}

export function filterLabels(html) {
  return [...filters(html).matchAll(/<a href="[^"]+"[^>]*>([^<]+)<\/a>/g)].map(
    ([, label]) => label,
  );
}

export function currentFilters(html) {
  return [
    ...filters(html).matchAll(/<a href="([^"]+)"[^>]*aria-current="page"/g),
  ].map(([, href]) => href);
}

export function careerHeadings(html) {
  return [...html.matchAll(/<h2 id="career-[^"]+">([^<]+)<\/h2>/g)].map(
    ([, text]) => text,
  );
}

export function careerSection(html, name) {
  const start = html.indexOf(`<h2 id="career-${name}">`);
  if (start < 0) return "";
  const next = html.indexOf('<h2 id="career-', start + 1);
  return html.slice(start, next < 0 ? undefined : next);
}

export function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

function channel(value) {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((index) =>
    parseInt(hex.slice(index, index + 2), 16),
  );
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrast(foreground, background) {
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort(
    (a, b) => b - a,
  );
  return (lighter + 0.05) / (darker + 0.05);
}

// The fixture site's identity owns the host the build writes into the sitemap,
// so the expectation is read from the same file the build reads.
export const SITE_HOST = readFileSync(join(fixtureSite, "identity.sh"), "utf8")
  .match(/^PORTFOLIO=(.*)$/m)[1]
  .trim();

// The name composed into every page title, for the tests that check the suffix
// does not reach a preview card.
export const SITE_NAME = readFileSync(join(fixtureSite, "identity.sh"), "utf8")
  .match(/^SITE_NAME="?([^"\n]*)"?$/m)[1]
  .trim();

// A redirect page forwards to a real route and is not a page of its own, so
// the page-wide tests skip it the way they skip the Pages 404 fallback. The
// refresh directive is what the redirect layout emits and nothing else does.
export function isRedirectPage(file) {
  return /http-equiv="refresh"/.test(readFileSync(file, "utf8"));
}

// The catalogue's page, spelled once for every test that reads it.
export function cataloguePage(base) {
  return join(base, "work", "projects", "index.html");
}

// The route set as a visitor could enumerate it: every index.html under the
// dist tree, with the Pages 404 fallback, the /404 route itself and redirects
// excluded. This walks the emitted filesystem rather than reading the sitemap,
// so a page with no sitemap entry and a sitemap entry with no page both fail
// below. A redirect is matched by what the redirect layout emits, not by a
// broad noindex match, so a real page that accidentally asks not to be
// indexed still fails the tests.
export function emittedRoutes(base) {
  const routes = [];
  for (const file of walk(base)) {
    if (!file.endsWith(".html")) {
      continue;
    }
    const rel = relative(base, file);
    if (rel === "404.html") {
      continue;
    }
    if (rel === "index.html") {
      routes.push("/");
    } else if (rel.endsWith("/index.html")) {
      const route = `/${rel.slice(0, -"index.html".length)}`;
      if (route !== "/404/" && !isRedirectPage(file)) {
        routes.push(route);
      }
    }
  }
  return routes.sort();
}

export function sitemapLocs(base) {
  const xml = readFileSync(join(base, "sitemap.xml"), "utf8");
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, loc]) => loc);
}

export function articleSlugs() {
  const projects = FIXTURE_ENV.CONTENT_DIR;
  return readdirSync(projects)
    .filter((name) => name.endsWith(".md"))
    .filter((name) =>
      /^category:\s*articles\s*$/m.test(
        readFileSync(join(projects, name), "utf8"),
      ),
    )
    .map((name) => name.replace(/\.md$/, ""));
}

// The fixture site, built once for the whole run. Every test file reads the
// same pages, so the build is keyed by a content fingerprint of what it was
// built from (including active vocabulary and ambient build env): a stale tree
// is never reused. Each process without the marker builds its own staging tree
// and the first rename wins; the rest discard theirs.
const FINGERPRINT_SOURCES = [
  "scripts",
  "layouts",
  "assets",
  "vendor",
  "vocabulary",
  "tests/fixtures/site",
];

function resolveVocabularyDir(env = process.env, baseDir = root) {
  return env.VOCABULARY_DIR
    ? resolve(baseDir, env.VOCABULARY_DIR)
    : join(baseDir, "vocabulary");
}

function isRenameRaceError(error, targetDir, exists = existsSync) {
  const code = error?.code;
  return (
    code === "EEXIST" ||
    code === "ENOTEMPTY" ||
    (code === "EPERM" && exists(targetDir))
  );
}

export function fingerprint({
  env = process.env,
  baseDir = root,
  sources = FINGERPRINT_SOURCES,
} = {}) {
  const vocabularyDir = resolveVocabularyDir(env, baseDir);
  const assetBase = env.ASSET_BASE || "/assets";
  const stylesheet = env.STYLESHEET || `${assetBase}/site.css`;
  const skyLevers = env.SKY_LEVERS || "";

  const hash = createHash("sha256");
  const effectiveEnv = [
    ["VOCABULARY_DIR", vocabularyDir],
    ["SKY_LEVERS", skyLevers],
    ["ASSET_BASE", assetBase],
    ["STYLESHEET", stylesheet],
  ];
  for (const [key, value] of effectiveEnv) {
    hash.update(`env:${key}=${value}\0`);
  }

  for (const source of sources) {
    const sourceDir =
      source === "vocabulary" ? vocabularyDir : resolve(baseDir, source);
    if (!existsSync(sourceDir)) {
      hash.update(`missing:${source}\0`);
      continue;
    }
    for (const file of walk(sourceDir).sort()) {
      const rel =
        source === "vocabulary"
          ? `vocabulary/${relative(sourceDir, file)}`
          : relative(baseDir, file);
      const content = readFileSync(file);
      hash.update(`file:${rel}\0${content.length}\0`);
      hash.update(content);
      hash.update("\0");
    }
  }
  return hash.digest("hex").slice(0, 16);
}

const sharedByDir = new Map();

export async function sharedSite(options = {}) {
  const {
    env = process.env,
    tmpDir = tmpdir(),
    rename = renameSync,
    exists = existsSync,
    waitMs = 120_000,
    pollMs = 50,
    sources = FINGERPRINT_SOURCES,
    baseDir = root,
  } = options;
  const buildSite =
    options.buildSite ??
    (options.env ? (dist) => build(dist, options.env) : build);
  const useDefaultCache = Object.keys(options).length === 0;
  const dir = join(
    tmpDir,
    `portfolio-build-${fingerprint({ env, baseDir, sources })}`,
  );
  const marker = join(dir, "index.html");
  if (useDefaultCache && sharedByDir.has(dir) && exists(marker)) {
    return sharedByDir.get(dir);
  }
  if (!exists(marker)) {
    let staging;
    try {
      staging = mkdtempSync(join(tmpDir, "portfolio-build-staging-"));
      buildSite(staging);
      try {
        rename(staging, dir);
        staging = undefined;
      } catch (error) {
        if (!isRenameRaceError(error, dir, exists)) {
          const wrapped = new Error(
            `failed to publish shared build from ${staging} to ${dir} (${error?.code ?? "unknown"}): ${error?.message ?? error}`,
            { cause: error },
          );
          if (error?.code) {
            wrapped.code = error.code;
          }
          throw wrapped;
        }
      }
    } finally {
      if (staging) {
        rmSync(staging, { recursive: true, force: true });
      }
    }
    const deadline = Date.now() + waitMs;
    while (!exists(marker)) {
      if (Date.now() > deadline) {
        throw new Error(`the shared build never appeared at ${dir}`);
      }
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
  }
  const result = {
    output: dir,
    htmlFiles: walk(dir).filter(
      (path) => path.endsWith(".html") && !isRedirectPage(path),
    ),
    siteCss: readFileSync(join(dir, "assets", "site.css"), "utf8"),
  };
  if (useDefaultCache) {
    sharedByDir.set(dir, result);
  }
  return result;
}

export { POSTER, posterHash };
