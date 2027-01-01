#!/usr/bin/env node
/**
 * Validate a built production dist/ tree.
 *
 * Checks that the core production routes and assets are present and non-empty,
 * that the dev-only sky levers module is absent, and that every <loc> entry in
 * dist/sitemap.xml resolves to a non-empty HTML file inside dist/.
 *
 *   node scripts/smoke-dist.mjs [dist]
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const REQUIRED_ROUTES = [
  "/",
  "/work/projects/",
  "/work/career/",
  "/about/",
  "/now/",
];

export const REQUIRED_FILES = [
  "404.html",
  "sitemap.xml",
  "assets/sky-poster.png",
];

export const FORBIDDEN_FILES = ["assets/sky-levers.mjs"];

function routeToRelativeFile(pathname) {
  if (pathname === "/") {
    return "index.html";
  }
  const trimmed = pathname.replace(/^\/+/, "");
  if (pathname.endsWith("/")) {
    return join(trimmed, "index.html");
  }
  if (trimmed.endsWith(".html")) {
    return trimmed;
  }
  return join(trimmed, "index.html");
}

function isNonEmptyFile(filePath) {
  if (!existsSync(filePath)) {
    return false;
  }
  const stats = statSync(filePath);
  return stats.isFile() && stats.size > 0;
}

export function smokeDist(distDir) {
  const resolvedDist = resolve(distDir);
  const errors = [];

  if (!existsSync(resolvedDist) || !statSync(resolvedDist).isDirectory()) {
    return {
      ok: false,
      sitemapCount: 0,
      errors: [`dist directory does not exist: ${resolvedDist}`],
    };
  }

  for (const route of REQUIRED_ROUTES) {
    const rel = routeToRelativeFile(route);
    const target = join(resolvedDist, rel);
    if (!isNonEmptyFile(target)) {
      errors.push(`missing or empty required route ${route} (${rel})`);
    }
  }

  for (const rel of REQUIRED_FILES) {
    const target = join(resolvedDist, rel);
    if (!isNonEmptyFile(target)) {
      errors.push(`missing or empty required file ${rel}`);
    }
  }

  for (const rel of FORBIDDEN_FILES) {
    const target = join(resolvedDist, rel);
    if (existsSync(target)) {
      errors.push(`dev-only file must not exist in production dist: ${rel}`);
    }
  }

  const sitemapPath = join(resolvedDist, "sitemap.xml");
  let sitemapCount = 0;

  if (isNonEmptyFile(sitemapPath)) {
    const xml = readFileSync(sitemapPath, "utf8");
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, loc]) =>
      loc.trim(),
    );
    sitemapCount = locs.length;

    if (locs.length === 0) {
      errors.push("sitemap.xml contains no <loc> entries");
    }

    for (const loc of locs) {
      let pathname;
      try {
        pathname = decodeURIComponent(new URL(loc).pathname);
      } catch {
        errors.push(`invalid URL in sitemap.xml <loc>: ${loc}`);
        continue;
      }

      const rel = routeToRelativeFile(pathname);
      const target = resolve(resolvedDist, rel);
      const insideDist =
        target === resolvedDist || target.startsWith(`${resolvedDist}${sep}`);

      if (!insideDist) {
        errors.push(`sitemap.xml <loc> resolves outside dist: ${loc}`);
        continue;
      }

      if (!target.endsWith(".html") || !isNonEmptyFile(target)) {
        errors.push(
          `sitemap.xml <loc> does not resolve to a non-empty HTML file: ${loc} (${rel})`,
        );
      }
    }
  }

  return {
    ok: errors.length === 0,
    sitemapCount,
    errors,
  };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const distDir = process.argv[2] ?? join(root, "dist");
  const result = smokeDist(distDir);
  if (!result.ok) {
    for (const error of result.errors) {
      console.error(`smoke-dist: ${error}`);
    }
    process.exit(1);
  }
  console.log(
    `smoke-dist: OK (${result.sitemapCount} sitemap routes verified in ${distDir})`,
  );
}
