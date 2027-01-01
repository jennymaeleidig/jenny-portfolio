// Shared site fixture cache: content hashing, env isolation, staging cleanup,
// and rename error handling.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fingerprint, root, sharedSite } from "./support/site.mjs";

function writeMinimalSite(dist) {
  mkdirSync(join(dist, "assets"), { recursive: true });
  writeFileSync(join(dist, "index.html"), "<!doctype html><title>ok</title>\n");
  writeFileSync(join(dist, "assets", "site.css"), "body { color: black; }\n");
}

function stagingDirs(dir) {
  return readdirSync(dir).filter((name) =>
    name.startsWith("portfolio-build-staging-"),
  );
}

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

test("vocabulary edits invalidate the fingerprint even with identical size and mtime", () => {
  const vocabDir = makeTempDir("portfolio-vocab-");
  try {
    cpSync(join(root, "vocabulary"), vocabDir, { recursive: true });
    const categories = join(vocabDir, "categories");
    const fixedTime = new Date("2026-01-01T00:00:00.000Z");
    utimesSync(categories, fixedTime, fixedTime);
    const original = readFileSync(categories, "utf8");
    const beforeStats = statSync(categories);

    const before = fingerprint({ env: { VOCABULARY_DIR: vocabDir } });

    // Replace one ASCII character with another so byte length stays identical.
    const edited = original.replace("Software", "SoftwarX");
    assert.equal(
      Buffer.byteLength(edited),
      Buffer.byteLength(original),
      "edited vocabulary keeps the exact same byte size",
    );
    assert.notEqual(edited, original);
    writeFileSync(categories, edited);
    utimesSync(categories, fixedTime, fixedTime);

    const afterStats = statSync(categories);
    assert.equal(afterStats.size, beforeStats.size);
    assert.equal(afterStats.mtimeMs, beforeStats.mtimeMs);

    const after = fingerprint({ env: { VOCABULARY_DIR: vocabDir } });
    assert.notEqual(after, before);
  } finally {
    rmSync(vocabDir, { recursive: true, force: true });
  }
});

test("same-size, same-mtime edits in other fingerprinted sources invalidate the fingerprint", () => {
  const fakeRoot = makeTempDir("portfolio-root-");
  try {
    const scriptsDir = join(fakeRoot, "scripts");
    const vocabDir = join(fakeRoot, "vocabulary");
    mkdirSync(scriptsDir, { recursive: true });
    mkdirSync(vocabDir, { recursive: true });
    const scriptFile = join(scriptsDir, "build.sh");
    const fixedTime = new Date("2026-01-01T00:00:00.000Z");
    writeFileSync(scriptFile, "echo alpha\n");
    utimesSync(scriptFile, fixedTime, fixedTime);
    writeFileSync(join(vocabDir, "categories"), "software=Software\n");
    const beforeStats = statSync(scriptFile);

    const sources = ["scripts", "vocabulary"];
    const before = fingerprint({ env: {}, baseDir: fakeRoot, sources });

    writeFileSync(scriptFile, "echo alphb\n");
    utimesSync(scriptFile, fixedTime, fixedTime);

    const afterStats = statSync(scriptFile);
    assert.equal(afterStats.size, beforeStats.size);
    assert.equal(afterStats.mtimeMs, beforeStats.mtimeMs);

    const after = fingerprint({ env: {}, baseDir: fakeRoot, sources });
    assert.notEqual(after, before);
  } finally {
    rmSync(fakeRoot, { recursive: true, force: true });
  }
});

test("ambient VOCABULARY_DIR, SKY_LEVERS, ASSET_BASE, and STYLESHEET resolve to distinct cache dirs", async () => {
  const workDir = makeTempDir("portfolio-env-cache-");
  const customVocab = join(workDir, "custom-vocab");
  cpSync(join(root, "vocabulary"), customVocab, { recursive: true });
  try {
    const variants = [
      {},
      { VOCABULARY_DIR: customVocab },
      { SKY_LEVERS: "1" },
      { ASSET_BASE: "/cdn-assets" },
      { STYLESHEET: "/assets/custom.css" },
    ];

    const outputs = [];
    for (const env of variants) {
      const site = await sharedSite({
        env,
        tmpDir: workDir,
        buildSite: writeMinimalSite,
      });
      outputs.push(site.output);
    }

    assert.equal(
      new Set(outputs).size,
      variants.length,
      "every ambient build configuration resolves to its own cache directory",
    );
    assert.deepEqual(stagingDirs(workDir), []);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test("a failing build removes its staging directory", async () => {
  const workDir = makeTempDir("portfolio-fail-cleanup-");
  try {
    await assert.rejects(
      () =>
        sharedSite({
          env: {},
          tmpDir: workDir,
          buildSite() {
            throw new Error("boom: synthetic build failure");
          },
        }),
      /boom: synthetic build failure/,
    );
    assert.deepEqual(
      stagingDirs(workDir),
      [],
      "no portfolio-build-staging-* directory is left behind after build failure",
    );
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

for (const code of ["EXDEV", "EACCES", "ENOSPC", "EPERM"]) {
  test(`non-race rename error ${code} fails immediately and cleans up staging`, async () => {
    const workDir = makeTempDir(`portfolio-rename-${code.toLowerCase()}-`);
    try {
      const started = Date.now();
      await assert.rejects(
        () =>
          sharedSite({
            env: {},
            tmpDir: workDir,
            buildSite: writeMinimalSite,
            rename() {
              const err = new Error(`simulated ${code}`);
              err.code = code;
              throw err;
            },
          }),
        (err) => {
          assert.equal(err.code, code);
          assert.equal(err.cause?.code, code);
          assert.match(err.message, new RegExp(code));
          return true;
        },
      );
      const elapsed = Date.now() - started;
      assert.ok(
        elapsed < 2_000,
        `expected immediate failure for ${code}, took ${elapsed}ms`,
      );
      assert.deepEqual(
        stagingDirs(workDir),
        [],
        `staging directory removed after ${code}`,
      );
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });
}

for (const code of ["EEXIST", "ENOTEMPTY", "EPERM"]) {
  test(`race rename error ${code} when target exists cleans up staging and reuses sibling build`, async () => {
    const workDir = makeTempDir(`portfolio-race-${code.toLowerCase()}-`);
    try {
      const site = await sharedSite({
        env: {},
        tmpDir: workDir,
        buildSite: writeMinimalSite,
        rename(_staging, targetDir) {
          // Simulate a sibling process winning the rename just before ours.
          writeMinimalSite(targetDir);
          const err = new Error(`simulated race ${code}`);
          err.code = code;
          throw err;
        },
      });
      assert.ok(site.output.startsWith(join(workDir, "portfolio-build-")));
      assert.equal(site.htmlFiles.length, 1);
      assert.match(site.siteCss, /color: black/);
      assert.deepEqual(
        stagingDirs(workDir),
        [],
        `losing staging directory removed after race ${code}`,
      );
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });
}
