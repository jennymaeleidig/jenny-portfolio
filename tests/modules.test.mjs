import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { FIXTURE_ENV, buildScript } from "./support/site.mjs";

// The shell modules are tested through the same interface a layout crosses:
// source the module, call the accessor, read the output.
const root = resolve(import.meta.dirname, "..");
const lib = join(root, "scripts", "lib.sh");
const identity = join(root, "scripts", "identity.sh");
const projects = join(root, "scripts", "projects.sh");
const career = join(root, "scripts", "career.sh");
const routes = join(root, "scripts", "routes.sh");
const shellModule = join(root, "layouts", "shell.sh");
const tabsModule = join(root, "layouts", "tabs.sh");

function shellIn(module, script, env = {}) {
  return execFileSync(
    "bash",
    ["-c", `source "$1"\n${script}`, "modules-test", module],
    {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, ...env },
    },
  );
}

function shell(script, env = {}) {
  return shellIn(lib, script, env);
}

// A sourced module that fails while loading must stop the caller, as it does
// in a layout under `set -e`.
function shellStrict(module, script, env = {}) {
  return execFileSync(
    "bash",
    ["-c", `set -e\nsource "$1"\n${script}`, "modules-test", module],
    {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, ...env },
    },
  );
}

const vocabularyDir = mkdtempSync(join(tmpdir(), "vocabulary-fixture-"));
writeFileSync(
  join(vocabularyDir, "statuses"),
  "# The statuses the fixture accepts\nactive=active\nwip=work in progress\n",
);
writeFileSync(
  join(vocabularyDir, "categories"),
  "# The categories the fixture accepts, in canonical order\ngames=Games\nsound=Sound\n",
);
writeFileSync(
  join(vocabularyDir, "career-sections"),
  "# The career sections the fixture accepts\nexperience=Experience\nskills=Skills\n",
);

const VOCABULARIES = [
  {
    domain: "statuses",
    words: ["active", "wip"],
  },
  {
    domain: "categories",
    words: ["games", "sound"],
  },
  {
    domain: "career-sections",
    words: ["experience", "skills"],
  },
];

for (const vocabulary of VOCABULARIES) {
  test(`${vocabulary.domain} come from one file, in canonical order`, () => {
    const expected = vocabulary.words.map((word) => `${word}\n`).join("");
    assert.equal(
      shell(`vocabulary_words ${vocabulary.domain}`, {
        VOCABULARY_DIR: vocabularyDir,
      }),
      expected,
    );
  });

  test(`${vocabulary.domain}: every word is accepted and carries a label`, () => {
    for (const word of vocabulary.words) {
      assert.equal(
        shell(`vocabulary_has ${vocabulary.domain} ${word} && echo yes`, {
          VOCABULARY_DIR: vocabularyDir,
        }),
        "yes\n",
        `${word} belongs`,
      );
      assert.notEqual(
        shell(`vocabulary_label ${vocabulary.domain} ${word}`, {
          VOCABULARY_DIR: vocabularyDir,
        }),
        "",
        `${word} has a label`,
      );
    }
  });
}

test("markdown is rendered with the pinned table and autolink extensions", () => {
  const html = shell(
    `printf '%s\\n' '| Tool | Pinned |' '| ---- | ------ |' '| cmark-gfm | yes |' '' 'https://example.com' | render_markdown`,
  );
  assert.match(html, /<table>/);
  assert.match(html, /href="https:\/\/example\.com"/);
});

test("an unknown word is rejected and carries no label", () => {
  for (const vocabulary of VOCABULARIES) {
    assert.equal(
      shell(`vocabulary_has ${vocabulary.domain} nonsense || echo no`, {
        VOCABULARY_DIR: vocabularyDir,
      }),
      "no\n",
      vocabulary.domain,
    );
    assert.equal(
      shell(`vocabulary_label ${vocabulary.domain} nonsense`, {
        VOCABULARY_DIR: vocabularyDir,
      }),
      "",
      vocabulary.domain,
    );
  }
});

test("only http and https are links", () => {
  assert.equal(shell("is_http_url https://example.com/a && echo yes"), "yes\n");
  assert.equal(shell("is_http_url http://example.com && echo yes"), "yes\n");
  assert.equal(
    shell("is_http_url ftp://example.com || echo no"),
    "no\n",
    "another scheme is not",
  );
  assert.equal(
    shell("is_http_url example.com || echo no"),
    "no\n",
    "a bare host is not",
  );
  assert.equal(
    shell("is_http_url 'https://example.com/a b' || echo no"),
    "no\n",
    "a space is not",
  );
});

test("a label may differ from its word, and a comment or blank line is not an entry", () => {
  assert.equal(
    shell("vocabulary_label statuses wip", {
      VOCABULARY_DIR: vocabularyDir,
    }),
    "work in progress\n",
  );
  assert.equal(
    shell("vocabulary_label categories games", {
      VOCABULARY_DIR: vocabularyDir,
    }),
    "Games\n",
  );
  assert.equal(
    shell("vocabulary_label career-sections skills", {
      VOCABULARY_DIR: vocabularyDir,
    }),
    "Skills\n",
  );

  const dir = mkdtempSync(join(tmpdir(), "vocabulary-"));
  writeFileSync(join(dir, "toys"), "# a comment\n\nblocks=Blocks # trailing\n");

  assert.equal(
    shell("vocabulary_words toys", { VOCABULARY_DIR: dir }),
    "blocks\n",
  );
  assert.equal(
    shell("vocabulary_label toys blocks", { VOCABULARY_DIR: dir }),
    "Blocks\n",
  );
});

test("vocabulary rejects words that are not lowercase slugs, while preserving punctuation in labels", () => {
  const validDir = mkdtempSync(join(tmpdir(), "vocabulary-valid-"));
  writeFileSync(
    join(validDir, "categories"),
    'games=Games & <span data-canary="1">Fun</span>\n',
  );
  assert.equal(
    shell("vocabulary_words categories", { VOCABULARY_DIR: validDir }),
    "games\n",
  );
  assert.equal(
    shell("vocabulary_label categories games", { VOCABULARY_DIR: validDir }),
    'Games & <span data-canary="1">Fun</span>\n',
  );

  const invalidCases = [
    ['canary" data-canary "=Canary\n', 'canary" data-canary "'],
    ["bad/word=Bad\n", "bad/word"],
    ["Upper=Upper\n", "Upper"],
    ["two words=Two Words\n", "two words"],
    ["missing-equals\n", "missing-equals"],
  ];

  for (const [line, expectedWord] of invalidCases) {
    const dir = mkdtempSync(join(tmpdir(), "vocabulary-invalid-"));
    writeFileSync(join(dir, "categories"), `games=Games\n${line}`);

    for (const cmd of [
      "vocabulary_entries categories",
      "vocabulary_words categories",
      "vocabulary_has categories games",
      "vocabulary_label categories games",
    ]) {
      const result = spawnSync(
        "bash",
        ["-c", `source "$1"\n${cmd}`, "t", lib],
        {
          cwd: root,
          encoding: "utf8",
          env: { ...process.env, VOCABULARY_DIR: dir },
        },
      );
      assert.notEqual(
        result.status,
        0,
        `${cmd} must fail on invalid word ${expectedWord}`,
      );
      assert.match(result.stderr, /invalid vocabulary word/);
      assert.equal(
        result.stdout,
        "",
        `${cmd} must not emit partial output on invalid vocabulary`,
      );
    }
  }
});

// A page on disk, so the frontmatter module is read the way a layout reads it.
function page(text) {
  const dir = mkdtempSync(join(tmpdir(), "frontmatter-"));
  const file = join(dir, "page.md");
  writeFileSync(file, text);
  return file;
}

test("the body is the page without its frontmatter", () => {
  const file = page("---\ntitle: A page\n---\n# A page\n\nProse.\n");
  assert.equal(shell(`frontmatter_body "${file}"`), "# A page\n\nProse.\n");
});

test("the opening paragraph is the text after an optional H1", () => {
  assert.equal(
    shell(
      `printf '%s\\n' '# Title' '' 'First *paragraph*.' '' 'Second.' | opening_paragraph`,
    ),
    "First *paragraph*.\n",
  );
  assert.equal(
    shell(`printf '%s\\n' 'No heading.' '' 'Second.' | opening_paragraph`),
    "No heading.\n",
  );
});

test("a file's opening paragraph drops its frontmatter", () => {
  const file = page("---\nphoto: /x\n---\n\nAbout paragraph.\n\nMore.\n");
  assert.equal(shell(`lead_paragraph "${file}"`), "About paragraph.\n");
});

test("scalars unquote their values and skip lists and mappings", () => {
  const file = page(
    [
      "---",
      'title: "A: title"',
      "photo: /assets/me.png",
      "tags: [one, two]",
      "links:",
      "  repo: https://example.com",
      "---",
      "# A page",
    ].join("\n"),
  );
  assert.equal(
    shell(`frontmatter_scalars "${file}"`),
    "title\tA: title\nphoto\t/assets/me.png\n",
  );
});

test("one scalar is read by name, and a missing key is empty", () => {
  const file = page("---\ntitle: A page\nstart: 2020-01\n---\n");
  assert.equal(shell(`frontmatter_value "${file}" start`), "2020-01\n");
  assert.equal(shell(`frontmatter_value "${file}" end`), "");
});

test("a trailing carriage return never reaches a value", () => {
  const file = page("---\nkey: value\r\n---\n");
  assert.equal(shell(`frontmatter_value "${file}" key`), "value\n");
});

test("CRLF frontmatter files parse and stage identically to LF files", () => {
  const lfSource = [
    "---",
    "year: 2026",
    "status: shipped",
    "category: software",
    "tags: [shell, parser]",
    "links:",
    "  - title: 'Repo'",
    "    url: 'https://example.com/repo'",
    "---",
    "# CRLF Project",
    "",
    "Opening paragraph with *emphasis*.",
    "",
    "Second paragraph.",
    "",
  ].join("\n");
  const crlfSource = lfSource.replace(/\n/g, "\r\n");

  const lfFile = page(lfSource);
  const crlfFile = page(crlfSource);

  assert.equal(
    shell(`frontmatter_records "${crlfFile}"`),
    shell(`frontmatter_records "${lfFile}"`),
    "frontmatter_records must emit identical records for CRLF and LF files",
  );
  assert.equal(
    shell(`frontmatter_scalars "${crlfFile}"`),
    shell(`frontmatter_scalars "${lfFile}"`),
    "frontmatter_scalars must emit identical scalars for CRLF and LF files",
  );
  const crlfBody = shell(`frontmatter_body "${crlfFile}"`);
  assert.equal(
    crlfBody,
    shell(`frontmatter_body "${lfFile}"`),
    "frontmatter_body must emit identical LF body for CRLF and LF files",
  );
  assert.equal(
    crlfBody.includes("\r"),
    false,
    "frontmatter_body must strip carriage returns from body lines",
  );

  const lfContent = mkdtempSync(join(tmpdir(), "stage-lf-content-"));
  const lfStaging = mkdtempSync(join(tmpdir(), "stage-lf-out-"));
  const lfMeta = mkdtempSync(join(tmpdir(), "stage-lf-meta-"));
  writeFileSync(join(lfContent, "crlf-project.md"), lfSource);

  const crlfContent = mkdtempSync(join(tmpdir(), "stage-crlf-content-"));
  const crlfStaging = mkdtempSync(join(tmpdir(), "stage-crlf-out-"));
  const crlfMeta = mkdtempSync(join(tmpdir(), "stage-crlf-meta-"));
  writeFileSync(join(crlfContent, "crlf-project.md"), crlfSource);

  const stageScript = join(root, "scripts", "stage.sh");
  const lfResult = spawnSync(
    stageScript,
    [lfContent, lfStaging, lfMeta, root],
    {
      cwd: root,
      encoding: "utf8",
    },
  );
  const crlfResult = spawnSync(
    stageScript,
    [crlfContent, crlfStaging, crlfMeta, root],
    { cwd: root, encoding: "utf8" },
  );

  assert.equal(lfResult.status, 0, `LF stage failed: ${lfResult.stderr}`);
  assert.equal(crlfResult.status, 0, `CRLF stage failed: ${crlfResult.stderr}`);
  assert.equal(
    readFileSync(join(crlfMeta, "crlf-project.sh"), "utf8"),
    readFileSync(join(lfMeta, "crlf-project.sh"), "utf8"),
    "staged sidecar must match between CRLF and LF sources",
  );
  assert.equal(
    readFileSync(join(crlfStaging, "2026-01-01 crlf-project.md"), "utf8"),
    readFileSync(join(lfStaging, "2026-01-01 crlf-project.md"), "utf8"),
    "staged markdown body must match between CRLF and LF sources",
  );
});

test("frontmatter records reject ASCII control characters in scalars, items and pairs", () => {
  /** @type {Array<[string, string[], string]>} */
  const cases = [
    [
      "scalar with unit separator",
      ["note: Honors\x1f/etc/passwd"],
      "invalid\tnote: Honors\x1f/etc/passwd\n",
    ],
    [
      "quoted scalar with unit separator",
      ['note: "Honors\x1f/etc/passwd"'],
      'invalid\tnote: "Honors\x1f/etc/passwd"\n',
    ],
    [
      "scalar with SOH control character",
      ["title: bad\x01value"],
      "invalid\ttitle: bad\x01value\n",
    ],
    [
      "scalar with embedded tab",
      ["title: two\twords"],
      "invalid\ttitle: two\twords\n",
    ],
    [
      "scalar with DEL control character",
      ["title: bad\x7fvalue"],
      "invalid\ttitle: bad\x7fvalue\n",
    ],
    [
      "inline tags with control character",
      ["tags: [good, bad\x1ftag]"],
      "invalid\ttags: [good, bad\x1ftag]\n",
    ],
    [
      "list item with control character",
      ["tags:", "  - bad\x1fitem"],
      "invalid\t  - bad\x1fitem\n",
    ],
    [
      "mapping pair with control character",
      ["meta:", "  key: bad\x1fvalue"],
      "invalid\t  key: bad\x1fvalue\n",
    ],
  ];
  for (const [name, lines, expected] of cases) {
    const file = page(["---", ...lines, "---"].join("\n"));
    assert.equal(shell(`frontmatter_records "${file}"`), expected, name);
  }
});

test("frontmatter_scalars fails, naming the file, when a line is invalid", () => {
  const file = page("---\nnote: Honors\x1f/tmp/outside\n---\n");
  assert.throws(
    () => shell(`frontmatter_scalars "${file}"`),
    (error) => {
      const failure = /** @type {{ stderr?: string, message?: string }} */ (
        error
      );
      return /page\.md/.test(String(failure.stderr ?? failure.message));
    },
  );
});

test("a links list yields a title and url record per link", () => {
  const file = page(
    [
      "---",
      "links:",
      "  - title: 'Dreamcast: Repair'",
      "    url: 'https://example.com/dreamcast'",
      "  - title: 'Jenny''s Build'",
      "    url: 'https://example.com/build'",
      "---",
    ].join("\n"),
  );
  assert.equal(
    shell(`frontmatter_records "${file}"`),
    "link\tlinks\tDreamcast: Repair\thttps://example.com/dreamcast\n" +
      "link\tlinks\tJenny's Build\thttps://example.com/build\n",
  );
});

test("a link title may carry any single-line text, and a quote is doubled", () => {
  const file = page(
    [
      "---",
      "links:",
      "  - title: 'Jenny''s \"Final\" Cut (#1) = C++ 🎮'",
      "    url: 'https://example.com/final?x=1&y=2#top'",
      "---",
    ].join("\n"),
  );
  assert.equal(
    shell(`frontmatter_records "${file}"`),
    'link\tlinks\tJenny\'s "Final" Cut (#1) = C++ 🎮\thttps://example.com/final?x=1&y=2#top\n',
  );
});

test("a link may be double-quoted, as a formatter writes it", () => {
  const file = page(
    [
      "---",
      "links:",
      '  - title: "Alan Zucconi\'s Journey"',
      '    url: "https://example.com/alan"',
      '  - title: "Jenny\'s \\"Final\\" Cut"',
      '    url: "https://example.com/final"',
      '  - title: "back\\\\slash"',
      '    url: "https://example.com/path"',
      "---",
    ].join("\n"),
  );
  assert.equal(
    shell(`frontmatter_records "${file}"`),
    "link\tlinks\tAlan Zucconi's Journey\thttps://example.com/alan\n" +
      'link\tlinks\tJenny\'s "Final" Cut\thttps://example.com/final\n' +
      "link\tlinks\tback\\slash\thttps://example.com/path\n",
  );
});

test("links must be quoted, paired title and url records", () => {
  /** @type {Array<[string, string[], string]>} */
  const cases = [
    [
      "unquoted title",
      ["links:", "  - title: Repo", "    url: 'https://example.com'"],
      "invalid\t  - title: Repo\ninvalid\t    url: 'https://example.com'\n",
    ],
    [
      "unquoted url",
      ["links:", "  - title: 'Repo'", "    url: https://example.com"],
      "invalid\t    url: https://example.com\n",
    ],
    [
      "url without title",
      ["links:", "    url: 'https://example.com'"],
      "invalid\t    url: 'https://example.com'\n",
    ],
    [
      "title without url",
      ["links:", "  - title: 'Repo'"],
      "invalid\t  - title: 'Repo'\n",
    ],
    [
      "unpaired quote",
      [
        "links:",
        "  - title: 'Jenny's Build'",
        "    url: 'https://example.com'",
      ],
      "invalid\t  - title: 'Jenny's Build'\ninvalid\t    url: 'https://example.com'\n",
    ],
    [
      "tab in title",
      ["links:", "  - title: 'two\twords'", "    url: 'https://example.com'"],
      "invalid\t  - title: 'two\twords'\ninvalid\t    url: 'https://example.com'\n",
    ],
    [
      "no space after title colon",
      ["links:", "  - title:'Repo'", "    url: 'https://example.com'"],
      "invalid\t  - title:'Repo'\ninvalid\t    url: 'https://example.com'\n",
    ],
    [
      "tab indentation",
      ["links:", "\t- title: 'Repo'", "\t  url: 'https://example.com'"],
      "invalid\t\t- title: 'Repo'\ninvalid\t\t  url: 'https://example.com'\n",
    ],
    [
      "control character",
      ["links:", "  - title: 'two\x01words'", "    url: 'https://example.com'"],
      "invalid\t  - title: 'two\x01words'\ninvalid\t    url: 'https://example.com'\n",
    ],
    [
      "unknown escape",
      ["links:", '  - title: "bad \\q"', "    url: 'https://example.com'"],
      "invalid\t  - title: \"bad \\q\"\ninvalid\t    url: 'https://example.com'\n",
    ],
    [
      "unescaped inner double quote",
      [
        "links:",
        '  - title: "bad "quote" here"',
        "    url: 'https://example.com'",
      ],
      'invalid\t  - title: "bad "quote" here"\ninvalid\t    url: \'https://example.com\'\n',
    ],
    [
      "unterminated double quote",
      ["links:", '  - title: "open', "    url: 'https://example.com'"],
      "invalid\t  - title: \"open\ninvalid\t    url: 'https://example.com'\n",
    ],
    [
      "escaped newline in a title",
      ["links:", '  - title: "two\\nwords"', "    url: 'https://example.com'"],
      "invalid\t  - title: \"two\\nwords\"\ninvalid\t    url: 'https://example.com'\n",
    ],
  ];
  for (const [name, lines, expected] of cases) {
    const file = page(["---", ...lines, "---"].join("\n"));
    assert.equal(shell(`frontmatter_records "${file}"`), expected, name);
  }
});

test("a title missing its url blames the title line, not the next link", () => {
  const file = page(
    [
      "---",
      "links:",
      "  - title: 'First'",
      "  - title: 'Second'",
      "    url: 'https://example.com/second'",
      "---",
    ].join("\n"),
  );
  assert.equal(
    shell(`frontmatter_records "${file}"`),
    "invalid\t  - title: 'First'\nlink\tlinks\tSecond\thttps://example.com/second\n",
  );
});

test("a sidecar value is shell-quoted so a leading tilde cannot expand", () => {
  assert.equal(
    shell(
      `value=$(shell_quote "a'b ~/notes"); eval "result=$value"; printf '%s' "$result"`,
    ),
    "a'b ~/notes",
  );
  assert.equal(shell(`shell_quote '~'`), "'~'");
});

test("shell_quote preserves quotes, tildes, backslashes, and ampersands across patsub_replacement modes", () => {
  const cases = [
    "",
    "~",
    "~/notes",
    "a'b",
    "'''",
    "back\\slash & amp",
    "a'b & c\\d ~e",
    "$HOME `uname` $(id)",
  ];
  for (const input of cases) {
    for (const mode of ["on", "off"]) {
      const toggle =
        mode === "on"
          ? "shopt -s patsub_replacement 2>/dev/null || true"
          : "shopt -u patsub_replacement 2>/dev/null || true";
      const output = shell(
        `${toggle}\nvalue=$(shell_quote "$TEST_INPUT")\neval "result=$value"\nprintf '%s' "$result"`,
        { TEST_INPUT: input },
      );
      assert.equal(
        output,
        input,
        `shell_quote round-trip failed (patsub_replacement ${mode}) for ${JSON.stringify(input)}`,
      );
    }
  }
});

test("has_control_chars rejects ASCII control characters and accepts UTF-8 text", () => {
  const rejected = [
    ["tab", "a\tb"],
    ["newline", "a\nb"],
    ["carriage return", "a\rb"],
    ["SOH", "a\x01b"],
    ["unit separator", "a\x1fb"],
    ["DEL", "a\x7fb"],
  ];
  for (const [label, value] of rejected) {
    const output = shell(
      `if has_control_chars "$TEST_VALUE"; then echo yes; else echo no; fi`,
      { TEST_VALUE: value },
    );
    assert.equal(output, "yes\n", `has_control_chars must reject ${label}`);
  }

  const accepted = ["", "Plain ASCII ~!@#$%^&*()_+", "C++ 🎮 — café · naïve"];
  for (const value of accepted) {
    const output = shell(
      `if has_control_chars "$TEST_VALUE"; then echo yes; else echo no; fi`,
      { TEST_VALUE: value },
    );
    assert.equal(
      output,
      "no\n",
      `has_control_chars must accept ${JSON.stringify(value)}`,
    );
  }
});

test("vocabulary_has caches lookups, invalidates on vocabulary_dir change, and rejects empty or multi-line words", () => {
  const secondDir = mkdtempSync(join(tmpdir(), "vocabulary-second-"));
  writeFileSync(join(secondDir, "statuses"), "archived=Archived\n");
  writeFileSync(join(secondDir, "career-sections"), "awards=Awards\n");

  const output = shell(
    `set -euo pipefail
vocabulary_has statuses active && echo hit1
vocabulary_has statuses wip && echo hit2
vocabulary_has career-sections experience && echo hit3
vocabulary_has statuses "" && echo bad_empty || echo reject_empty
vocabulary_has statuses $'active\\nwip' && echo bad_nl || echo reject_nl
vocabulary_has statuses '*' && echo bad_glob || echo reject_glob
vocabulary_dir=${JSON.stringify(secondDir)}
vocabulary_has statuses active && echo stale || echo invalidated
vocabulary_has statuses archived && echo reloaded
vocabulary_has career-sections awards && echo reloaded_hyphen`,
    { VOCABULARY_DIR: vocabularyDir },
  );

  assert.equal(
    output,
    [
      "hit1",
      "hit2",
      "hit3",
      "reject_empty",
      "reject_nl",
      "reject_glob",
      "invalidated",
      "reloaded",
      "reloaded_hyphen",
      "",
    ].join("\n"),
  );
});

const bash32 = (() => {
  try {
    return execFileSync("/bin/bash", ["--version"], {
      encoding: "utf8",
    }).includes("version 3.2");
  } catch {
    return false;
  }
})();

test(
  "a sidecar value survives the bash 3.2 quoting floor",
  { skip: bash32 ? false : "/bin/bash is not bash 3.2" },
  () => {
    const output = execFileSync(
      "/bin/bash",
      [
        "-c",
        `source "$1"\nvalue=$(shell_quote "a'b ~/notes")\neval "result=$value"\nprintf '%s' "$result"`,
        "modules-test",
        lib,
      ],
      { cwd: root, encoding: "utf8" },
    );
    assert.equal(output, "a'b ~/notes");
  },
);

test("html_escape and _html_escape escape &, <, >, and double quotes while leaving single quotes intact", () => {
  /** @type {Array<[string, string, string]>} */
  const cases = [
    ["plain text", "Hello world", "Hello world"],
    ["ampersand", "A & B & C", "A &amp; B &amp; C"],
    [
      "angle brackets",
      "<script>alert(1)</script>",
      "&lt;script&gt;alert(1)&lt;/script&gt;",
    ],
    ["double quotes", 'say "hi"', "say &quot;hi&quot;"],
    ["single quotes stay unescaped", "Jenny's 'build'", "Jenny's 'build'"],
    [
      "combined HTML characters",
      `AT&T <"1" & '2'>`,
      "AT&amp;T &lt;&quot;1&quot; &amp; '2'&gt;",
    ],
    ["already escaped entity", "&amp;", "&amp;amp;"],
    ["empty string", "", ""],
    [
      "multiline text",
      "line 1 & <tag>\nline 2 \"quote\" 'single'",
      "line 1 &amp; &lt;tag&gt;\nline 2 &quot;quote&quot; 'single'",
    ],
    ["backslashes and format chars", "a\\b %s -n", "a\\b %s -n"],
  ];

  for (const [name, input, expected] of cases) {
    assert.equal(
      shell(`set -u\nhtml_escape "$INPUT"`, { INPUT: input }),
      expected,
      `html_escape: ${name}`,
    );
    assert.equal(
      shell(`set -u\nout=""\n_html_escape out "$INPUT"\nprintf '%s' "$out"`, {
        INPUT: input,
      }),
      expected,
      `_html_escape: ${name}`,
    );
  }

  // Omitted argument under set -u produces an empty string.
  assert.equal(shell(`set -u\nhtml_escape`), "");
  assert.equal(
    shell(`set -u\nout="x"\n_html_escape out\nprintf '%s' "$out"`),
    "",
  );

  // In-place assignment into the same variable works safely.
  assert.equal(
    shell(
      `set -u\ntext='a & <b> "c"'\n_html_escape text "$text"\nprintf '%s' "$text"`,
    ),
    "a &amp; &lt;b&gt; &quot;c&quot;",
  );
});

test("html_escape produces identical output with patsub_replacement enabled or disabled", () => {
  const input = `A & <"B"> 'C'`;
  const expected = "A &amp; &lt;&quot;B&quot;&gt; 'C'";
  for (const flag of ["-s", "-u"]) {
    const output = shell(
      `shopt ${flag} patsub_replacement 2>/dev/null || true\nhtml_escape "$INPUT"`,
      { INPUT: input },
    );
    assert.equal(output, expected, `shopt ${flag} patsub_replacement`);
  }
});

test("html_escape and _html_escape run in pure Bash without invoking sed", () => {
  const input = `A & <"B"> 'C'\nline 2`;
  const expected = "A &amp; &lt;&quot;B&quot;&gt; 'C'\nline 2";
  assert.equal(
    shell(`PATH=""\nhtml_escape "$INPUT"`, { INPUT: input }),
    expected,
  );
  assert.equal(
    shell(`PATH=""\n_html_escape out "$INPUT"\nprintf '%s' "$out"`, {
      INPUT: input,
    }),
    expected,
  );
});

test(
  "html_escape and _html_escape survive the bash 3.2 compatibility floor",
  { skip: bash32 ? false : "/bin/bash is not bash 3.2" },
  () => {
    const input = `AT&T <"1" & '2'>\nline 2`;
    const expected = "AT&amp;T &lt;&quot;1&quot; &amp; '2'&gt;\nline 2";
    const escaped = execFileSync(
      "/bin/bash",
      [
        "-c",
        `set -u\nsource ./scripts/lib.sh\nPATH=""\nhtml_escape "$1"`,
        "modules-test",
        input,
      ],
      { cwd: root, encoding: "utf8" },
    );
    assert.equal(escaped, expected);

    const inPlace = execFileSync(
      "/bin/bash",
      [
        "-c",
        `set -u\nsource ./scripts/lib.sh\nPATH=""\n_html_escape out "$1"\nprintf '%s' "$out"`,
        "modules-test",
        input,
      ],
      { cwd: root, encoding: "utf8" },
    );
    assert.equal(inPlace, expected);
  },
);

test("lists, mappings and unparseable lines keep their record shapes", () => {
  const file = page(
    [
      "---",
      "tags: [one]",
      "links:",
      "  repo: https://example.com",
      "nonsense line",
      "---",
    ].join("\n"),
  );
  assert.equal(
    shell(`frontmatter_records "${file}"`),
    "item\ttags\tone\npair\tlinks\trepo\thttps://example.com\ninvalid\tnonsense line\n",
  );
});

// A project sidecar is the module's storage, not its interface. These tests
// write one so the module can be read the way a layout reads it.
function projectDir() {
  return mkdtempSync(join(tmpdir(), "projects-"));
}

function projectSidecar(dir, slug, overrides = {}) {
  const facts = {
    META_SLUG: `'${slug}'`,
    META_TITLE: `'Title ${slug}'`,
    META_BLURB: `'<p>Blurb ${slug}.</p>'`,
    META_BLURB_TEXT: `'Blurb ${slug}.'`,
    META_YEAR: "2026",
    META_STATUS: "shipped",
    META_CATEGORY: "games",
    META_COVER: "''",
    META_ORDER: "''",
    META_PUBLICATION: "''",
    META_FEATURED: "''",
    META_TAGS: "()",
    META_LINKS: "()",
    ...overrides,
  };
  writeFileSync(
    join(dir, `${slug}.sh`),
    Object.entries(facts)
      .map(([key, value]) => `${key}=${value}`)
      .join("\n"),
  );
}

test("identity facts are read through one interface", () => {
  const dir = mkdtempSync(join(tmpdir(), "identity-"));
  const file = join(dir, "identity.sh");
  writeFileSync(
    file,
    `FULL_NAME="Example Name"
SITE_NAME="Example Site"
TAGLINE="Test Tagline"
LOCATION="Example City, EX"
PORTFOLIO=https://example.com
EMAIL=hello@example.com
PRIMARY_LINKS=("Email"$'\\t'"mailto:hello@example.com" "GitHub"$'\\t'"https://example.com/github")
`,
  );

  assert.equal(
    shellIn(identity, "identity_value SITE_NAME", { IDENTITY_FILE: file }),
    "Example Site",
  );
  assert.equal(
    shellIn(identity, "identity_links", { IDENTITY_FILE: file }),
    "Email\tmailto:hello@example.com\nGitHub\thttps://example.com/github\n",
  );
  assert.throws(() =>
    shellIn(identity, "identity_value nonsense", { IDENTITY_FILE: file }),
  );
});

test("identity refuses a missing required fact, naming the file", () => {
  const dir = mkdtempSync(join(tmpdir(), "identity-missing-"));
  const file = join(dir, "identity.sh");
  writeFileSync(
    file,
    `FULL_NAME="Example Name"
SITE_NAME="Example Site"
PORTFOLIO=https://example.com
EMAIL=hello@example.com
PRIMARY_LINKS=("Email"$'\\t'"mailto:hello@example.com")
`,
  );

  assert.throws(
    () =>
      shellStrict(identity, "identity_value SITE_NAME", {
        IDENTITY_FILE: file,
      }),
    (error) => {
      const failure = /** @type {{ stderr?: string, message?: string }} */ (
        error
      );
      return /identity\.sh.*TAGLINE/.test(
        String(failure.stderr ?? failure.message),
      );
    },
  );
});

test("project records come in catalogue order and answer the fields a caller names", () => {
  const dir = projectDir();
  projectSidecar(dir, "alpha", { META_YEAR: "2024" });
  projectSidecar(dir, "beta", { META_YEAR: "2026" });
  projectSidecar(dir, "pinned", { META_YEAR: "2020", META_ORDER: "1" });

  assert.equal(
    shellIn(projects, "project_records slug title year", { META_DIR: dir }),
    "pinned\u001fTitle pinned\u001f2020\nbeta\u001fTitle beta\u001f2026\nalpha\u001fTitle alpha\u001f2024\n",
  );
});

test("one project's facts are read by name, never by sidecar variable", () => {
  const dir = projectDir();
  projectSidecar(dir, "alpha", { META_FEATURED: "true", META_STATUS: "wip" });

  assert.equal(
    shellIn(projects, "project_show alpha title status featured year", {
      META_DIR: dir,
    }),
    "Title alpha\u001fwip\u001ftrue\u001f2026\n",
  );
});

test("publishability follows the article rule", () => {
  const dir = projectDir();
  projectSidecar(dir, "article", {
    META_CATEGORY: "articles",
    META_PUBLICATION: "'https://example.com/article'",
  });
  projectSidecar(dir, "page", { META_CATEGORY: "software" });

  assert.equal(
    shellIn(projects, "project_show article publishable publication", {
      META_DIR: dir,
    }),
    "false\u001fhttps://example.com/article\n",
  );
  assert.equal(
    shellIn(projects, "project_show page publishable", { META_DIR: dir }),
    "true\n",
  );
});

test("a project row resolves a page to its route and an article to its publication", () => {
  const dir = projectDir();
  projectSidecar(dir, "article", {
    META_CATEGORY: "articles",
    META_PUBLICATION: "'https://example.com/article'",
  });
  projectSidecar(dir, "page", { META_CATEGORY: "software" });
  const dist = mkdtempSync(join(tmpdir(), "routes-rows-"));

  assert.equal(
    shellIn(routes, "project_row_records href slug", {
      META_DIR: dir,
      DIST: dist,
    }),
    "https://example.com/article\u001farticle\n/projects/page/\u001fpage\n",
  );
});

test("a project's blurb is available as rendered markup and as plain text", () => {
  const dir = projectDir();
  projectSidecar(dir, "alpha", {
    META_BLURB: "'<p>Guns &amp; roses.</p>'",
    META_BLURB_TEXT: "'Guns & roses.'",
  });

  assert.equal(
    shellIn(projects, "project_show alpha blurb blurb_text", { META_DIR: dir }),
    "<p>Guns &amp; roses.</p>\u001fGuns & roses.\n",
  );
});

test("links and tags are ordered record streams, not fields on a row", () => {
  const dir = projectDir();
  projectSidecar(dir, "alpha", {
    META_LINKS:
      "('First\thttps://example.com/one' 'Second\thttps://example.com/two')",
    META_TAGS: "('c++' 'narrative')",
  });

  assert.equal(
    shellIn(projects, "project_links alpha", { META_DIR: dir }),
    "First\thttps://example.com/one\nSecond\thttps://example.com/two\n",
  );
  assert.equal(
    shellIn(projects, "project_tags alpha", { META_DIR: dir }),
    "c++\nnarrative\n",
  );
});

test("empty META_LINKS and META_TAGS arrays exit zero with empty output under set -euo pipefail", () => {
  const dir = projectDir();
  projectSidecar(dir, "empty-arrays", {
    META_LINKS: "()",
    META_TAGS: "()",
  });

  for (const fn of ["project_links", "project_tags"]) {
    const result = spawnSync(
      "bash",
      [
        "-c",
        `set -euo pipefail\nsource "$1"\n${fn} empty-arrays`,
        "t",
        projects,
      ],
      {
        cwd: root,
        encoding: "utf8",
        env: { ...process.env, META_DIR: dir },
      },
    );
    assert.equal(
      result.status,
      0,
      `${fn} must exit zero on empty array under set -u: ${result.stderr}`,
    );
    assert.equal(result.stdout, "", `${fn} must emit empty output`);
  }
});

test("an unknown project field is an error, not an empty column", () => {
  const dir = projectDir();
  projectSidecar(dir, "alpha");

  assert.throws(() =>
    shellIn(projects, "project_show alpha nonsense", { META_DIR: dir }),
  );
  assert.throws(() =>
    shellIn(projects, "project_show alpha href", { META_DIR: dir }),
  );
  assert.throws(() =>
    shellIn(projects, "project_records slug nonsense", { META_DIR: dir }),
  );
  assert.throws(() =>
    shellIn(projects, "project_records slug links", { META_DIR: dir }),
  );
});

test("project_records projects from the staged catalogue index and falls back to raw sidecars when missing or stale", () => {
  const work = mkdtempSync(join(tmpdir(), "projects-staged-"));
  const contentDir = join(work, "content");
  const stagingDir = join(work, "staging");
  const metaDir = join(work, "meta");
  mkdirSync(contentDir);
  mkdirSync(stagingDir);
  mkdirSync(metaDir);

  writeFileSync(
    join(contentDir, "pinned-two.md"),
    "---\nyear: 2020\nstatus: shipped\ncategory: games\norder: 2\n---\n\n# Pinned Two\n\nSecond pinned project.\n",
  );
  writeFileSync(
    join(contentDir, "pinned-one.md"),
    "---\nyear: 2019\nstatus: shipped\ncategory: software\norder: 1\n---\n\n# Pinned One\n\nFirst pinned project.\n",
  );
  writeFileSync(
    join(contentDir, "zeta-2026.md"),
    "---\nyear: 2026\nstatus: shipped\ncategory: software\nfeatured: true\n---\n\n# Zeta\n\nNewest software.\n",
  );
  writeFileSync(
    join(contentDir, "essay-2026.md"),
    "---\nyear: 2026\nstatus: shipped\ncategory: articles\npublication: https://example.com/essay\n---\n\n# Essay\n\nAn external article.\n",
  );
  writeFileSync(
    join(contentDir, "older-2024.md"),
    "---\nyear: 2024\nstatus: shipped\ncategory: games\n---\n\n# Older\n\nOlder game.\n",
  );

  execFileSync(
    join(root, "scripts", "stage.sh"),
    [contentDir, stagingDir, metaDir, root],
    { cwd: root, encoding: "utf8" },
  );

  const indexPath = join(metaDir, ".catalogue.usv");
  assert.equal(
    existsSync(indexPath),
    true,
    "stage.sh must write .catalogue.usv",
  );
  assert.equal(
    readFileSync(indexPath, "utf8").includes("/projects/"),
    false,
    "the staged catalogue index must not store route addresses",
  );

  const expected =
    [
      "2019\u001fpinned-one\u001ftrue\u001f1\u001fsoftware\u001f",
      "2020\u001fpinned-two\u001ftrue\u001f2\u001fgames\u001f",
      "2026\u001fessay-2026\u001ffalse\u001f\u001farticles\u001fhttps://example.com/essay",
      "2026\u001fzeta-2026\u001ftrue\u001f\u001fsoftware\u001f",
      "2024\u001folder-2024\u001ftrue\u001f\u001fgames\u001f",
    ].join("\n") + "\n";

  // Fast path: staged index projection in arbitrary caller order.
  assert.equal(
    shellIn(
      projects,
      "project_records year slug publishable order category publication",
      { META_DIR: metaDir },
    ),
    expected,
  );

  // Unknown field validation must still fail when the staged index is present.
  assert.throws(() =>
    shellIn(projects, "project_records slug nonsense", { META_DIR: metaDir }),
  );
  assert.throws(() =>
    shellIn(projects, "project_records slug tags", { META_DIR: metaDir }),
  );

  // Stale index fallback: a sidecar newer than .catalogue.usv bypasses the index.
  const past = new Date(Date.now() - 60_000);
  utimesSync(indexPath, past, past);
  projectSidecar(metaDir, "fresh-top", {
    META_YEAR: "2018",
    META_ORDER: "0",
    META_CATEGORY: "hardware",
  });
  const staleRows = shellIn(projects, "project_records slug order category", {
    META_DIR: metaDir,
  });
  assert.equal(
    staleRows.split("\n")[0],
    "fresh-top\u001f0\u001fhardware",
    "a sidecar newer than .catalogue.usv must trigger the fallback scan",
  );

  // Missing index fallback: deleting .catalogue.usv and the extra sidecar matches staged order.
  rmSync(indexPath);
  rmSync(join(metaDir, "fresh-top.sh"));
  assert.equal(
    shellIn(
      projects,
      "project_records year slug publishable order category publication",
      { META_DIR: metaDir },
    ),
    expected,
  );
});

test("project_row_records filters by --category without altering href resolution", () => {
  const dir = projectDir();
  projectSidecar(dir, "article", {
    META_CATEGORY: "articles",
    META_PUBLICATION: "'https://example.com/article'",
  });
  projectSidecar(dir, "tool", { META_CATEGORY: "software" });
  projectSidecar(dir, "game", { META_CATEGORY: "games" });
  const dist = mkdtempSync(join(tmpdir(), "routes-category-"));

  assert.equal(
    shellIn(
      routes,
      "project_row_records --category software href slug category",
      {
        META_DIR: dir,
        DIST: dist,
      },
    ),
    "/projects/tool/\u001ftool\u001fsoftware\n",
  );
  assert.equal(
    shellIn(routes, "project_row_records --category articles href slug", {
      META_DIR: dir,
      DIST: dist,
    }),
    "https://example.com/article\u001farticle\n",
  );
  assert.equal(
    shellIn(routes, 'project_row_records --category "" slug', {
      META_DIR: dir,
      DIST: dist,
    }),
    "article\ngame\ntool\n",
  );
});

// A career entry on disk, so the career module is read the way the layout
// reads it.
function careerEntry(dir, section, name, frontmatter, body = "") {
  const folder = join(dir, section);
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, `${name}.md`),
    `---\n${frontmatter.trim()}\n---\n${body}`,
  );
}

test("roles group by employer identity and carry only disclosure facts", () => {
  const dir = mkdtempSync(join(tmpdir(), "career-roles-"));
  careerEntry(
    dir,
    "experience",
    "captech-2025",
    "employer: Captech\nlocation: Richmond, VA\ntitle: Staff Engineer\nstart: 2025-09\nend: present",
    "- Led the work.\n",
  );
  careerEntry(
    dir,
    "experience",
    "captech-2023",
    "employer: Captech\nlocation: Richmond, VA\ntitle: Engineer\nstart: 2023-09\nend: 2025-04",
  );
  careerEntry(
    dir,
    "experience",
    "other-workshop",
    "employer: Other Workshop\nlocation: Petersburg, VA\ntitle: Builder\nstart: 2024-06\nend: 2024-12",
  );

  const body = join(dir, "experience", "captech-2025.md");
  assert.equal(
    shellIn(career, `career_section_records experience "${dir}"`),
    "disclosure\u001fStaff Engineer - Captech\u001fRichmond, VA\u001fSeptember 2025 – Present\u001f\u001f" +
      body +
      "\n" +
      "disclosure\u001fEngineer - Captech\u001fRichmond, VA\u001fSeptember 2023 – April 2025\u001f\u001f" +
      join(dir, "experience", "captech-2023.md") +
      "\n" +
      "disclosure\u001fBuilder - Other Workshop\u001fPetersburg, VA\u001fJune 2024 – December 2024\u001f\u001f" +
      join(dir, "experience", "other-workshop.md") +
      "\n",
  );
});

test("education is disclosed from its own fields, newest first", () => {
  const dir = mkdtempSync(join(tmpdir(), "career-education-"));
  careerEntry(
    dir,
    "education",
    "second",
    "institution: Second College\nlocation: Blacksburg, VA\ndegree: BS, Computer Science\nstart: 2019-08\nend: 2023-05\nnote: 3.9/4.0",
  );
  careerEntry(
    dir,
    "education",
    "first",
    // pi-lens-ignore: typos:unknown -- BA is a degree abbreviation, not a misspelling
    "institution: First School\nlocation: Roanoke, VA\ndegree: BA, English\nstart: 2014\nend: 2018",
  );

  assert.equal(
    shellIn(career, `career_section_records education "${dir}"`),
    "disclosure\u001fBS, Computer Science - Second College\u001fBlacksburg, VA\u001fAugust 2019 – May 2023\u001f3.9/4.0\u001f\n" +
      "disclosure\u001fBA, English - First School\u001fRoanoke, VA\u001f2014 – 2018\u001f\u001f\n",
  );
});

test("skills are emitted as group and item records, keeping grouped skills whole", () => {
  const dir = mkdtempSync(join(tmpdir(), "career-skills-"));
  writeFileSync(
    join(dir, "skills.md"),
    "- **Data and cloud:** AWS (S3, EMR, DynamoDB), SQL\n- **Languages:** C, Bash\n",
  );

  assert.equal(
    shellIn(career, `career_section_records skills "${dir}"`),
    "group\u001fData and cloud\n" +
      "item\u001fAWS (S3, EMR, DynamoDB)\n" +
      "item\u001fSQL\n" +
      "group\u001fLanguages\n" +
      "item\u001fC\n" +
      "item\u001fBash\n",
  );
});

test("an unknown career field fails, naming the file", () => {
  const dir = mkdtempSync(join(tmpdir(), "career-typo-"));
  careerEntry(
    dir,
    "experience",
    "typo",
    "employer: Captech\nlocation: Richmond, VA\ntitle: Engineer\nstart: 2020\nend: 2021\ncolour: blue",
  );

  assert.throws(
    () => shellIn(career, `career_section_records experience "${dir}"`),
    (error) => {
      const failure = /** @type {{ stderr?: string, message?: string }} */ (
        error
      );
      return /typo\.md/.test(String(failure.stderr ?? failure.message));
    },
  );
});

test("non-scalar and malformed career frontmatter lines fail, naming the file", () => {
  const cases = [
    [
      "experience",
      "list-field",
      "employer: Captech\nlocation: Richmond, VA\ntitle: Engineer\nstart: 2020\nend: 2021\ntags:\n  - bash",
    ],
    [
      "experience",
      "nested-map",
      "employer: Captech\nlocation: Richmond, VA\ntitle: Engineer\nstart: 2020\nend: 2021\nmeta:\n  team: platform",
    ],
    [
      "experience",
      "links-list",
      'employer: Captech\nlocation: Richmond, VA\ntitle: Engineer\nstart: 2020\nend: 2021\nlinks:\n  - title: "Site"\n    url: "https://example.com"',
    ],
    [
      "experience",
      "malformed-line",
      "employer: Captech\nlocation: Richmond, VA\ntitle: Engineer\nstart: 2020\nend: 2021\nnot valid yaml",
    ],
    [
      "education",
      "edu-list",
      "institution: Test College\nlocation: Richmond, VA\ndegree: BS, CS\nstart: 2020\nend: 2024\nhonors:\n  - Dean's List",
    ],
    [
      "education",
      "edu-map",
      "institution: Test College\nlocation: Richmond, VA\ndegree: BS, CS\nstart: 2020\nend: 2024\nmeta:\n  track: systems",
    ],
    [
      "education",
      "edu-malformed",
      "institution: Test College\nlocation: Richmond, VA\ndegree: BS, CS\nstart: 2020\nend: 2024\nnot valid yaml",
    ],
  ];

  for (const [section, name, frontmatter] of cases) {
    const dir = mkdtempSync(join(tmpdir(), `career-${name}-`));
    careerEntry(dir, section, name, frontmatter);

    assert.throws(
      () => shellIn(career, `career_section_records ${section} "${dir}"`),
      (error) => {
        const failure = /** @type {{ stderr?: string, message?: string }} */ (
          error
        );
        return new RegExp(`${name}\\.md`).test(
          String(failure.stderr ?? failure.message),
        );
      },
      `${section}/${name}.md must fail validation`,
    );
  }
});

test("date_label prints out-of-range YYYY-MM months and freeform dates unchanged", () => {
  assert.equal(shellIn(career, `date_label "2024-00"`), "2024-00");
  assert.equal(shellIn(career, `date_label "2024-13"`), "2024-13");
  assert.equal(shellIn(career, `date_label "Spring 2024"`), "Spring 2024");
  assert.equal(shellIn(career, `date_label "2024-01"`), "January 2024");
  assert.equal(shellIn(career, `date_label "2024-12"`), "December 2024");
  assert.equal(shellIn(career, `date_label "2024"`), "2024");
  assert.equal(shellIn(career, `date_label "present"`), "Present");
  assert.equal(shellIn(career, `date_label ""`), "Present");

  const dir = mkdtempSync(join(tmpdir(), "career-dates-"));
  careerEntry(
    dir,
    "education",
    "fallback-dates",
    "institution: Example College\nlocation: Richmond, VA\ndegree: BS\nstart: 2024-00\nend: 2024-13",
  );
  assert.equal(
    shellIn(career, `career_section_records education "${dir}"`),
    "disclosure\u001fBS - Example College\u001fRichmond, VA\u001f2024-00 – 2024-13\u001f\u001f\n",
  );
});

test("career_check_field rejects unit separator and tab delimiters", () => {
  assert.throws(() =>
    shellIn(career, `career_check_field test.md note $'a\\037b'`),
  );
  assert.throws(() =>
    shellIn(career, `career_check_field test.md note $'a\\tb'`),
  );
  assert.equal(shellIn(career, `career_check_field test.md note 'Honors'`), "");
});

test("scripts/build.sh rejects an education file with a unit-separator-injected note without reading outside files", () => {
  const work = mkdtempSync(join(tmpdir(), "career-canary-"));
  const canaryFile = join(work, "canary.txt");
  const canaryMarker = "CANARY_LOCAL_FILE_READ_9f8a7b6c";
  writeFileSync(canaryFile, `${canaryMarker}\n`);

  const testCareerDir = join(work, "career");
  careerEntry(
    testCareerDir,
    "experience",
    "role",
    "employer: Example Co\nlocation: Test City\ntitle: Engineer\nstart: 2024\nend: present",
    "- Worked on projects.\n",
  );
  careerEntry(
    testCareerDir,
    "volunteering",
    "org",
    "organization: Example Org\nlocation: Test City\ntitle: Helper\nstart: 2023\nend: 2024",
    "- Helped out.\n",
  );
  mkdirSync(join(testCareerDir, "education"), { recursive: true });
  writeFileSync(join(testCareerDir, "skills.md"), "- **Languages:** Bash\n");
  writeFileSync(
    join(testCareerDir, "education", "canary-test.md"),
    `---\ninstitution: Test University\nlocation: Test City\ndegree: BS\nstart: 2020\nend: 2024\nnote: Honors\x1f${canaryFile}\n---\n`,
  );

  const dist = join(work, "dist");
  const result = spawnSync(buildScript, [dist], {
    cwd: root,
    env: { ...process.env, ...FIXTURE_ENV, CAREER_DIR: testCareerDir },
    encoding: "utf8",
  });

  assert.notEqual(
    result.status,
    0,
    "the build must reject an education file with a 0x1F control character",
  );
  assert.match(result.stderr, /canary-test\.md/);
  for (const rel of [
    join("work", "career", "index.html"),
    join("work", "career", "education", "index.html"),
  ]) {
    const outPath = join(dist, rel);
    if (existsSync(outPath)) {
      assert.doesNotMatch(
        readFileSync(outPath, "utf8"),
        /CANARY_LOCAL_FILE_READ_9f8a7b6c/,
      );
    }
  }
});

test("scripts/build.sh rejects a career body file that resolves outside CAREER_DIR", () => {
  const work = mkdtempSync(join(tmpdir(), "career-symlink-"));
  const outsideFile = join(work, "outside.md");
  const canaryMarker = "CANARY_SYMLINK_ESCAPE_9f8a7b6c";
  writeFileSync(
    outsideFile,
    `---\nemployer: Outside\nlocation: Elsewhere\ntitle: Role\nstart: 2024\nend: 2025\n---\n${canaryMarker}\n`,
  );

  const testCareerDir = join(work, "career");
  mkdirSync(join(testCareerDir, "experience"), { recursive: true });
  mkdirSync(join(testCareerDir, "volunteering"), { recursive: true });
  mkdirSync(join(testCareerDir, "education"), { recursive: true });
  writeFileSync(join(testCareerDir, "skills.md"), "- **Languages:** Bash\n");
  symlinkSync(outsideFile, join(testCareerDir, "experience", "escape.md"));

  const dist = join(work, "dist");
  const result = spawnSync(buildScript, [dist], {
    cwd: root,
    env: { ...process.env, ...FIXTURE_ENV, CAREER_DIR: testCareerDir },
    encoding: "utf8",
  });

  assert.notEqual(
    result.status,
    0,
    "the build must reject a career body file resolving outside CAREER_DIR",
  );
  assert.match(result.stderr, /escape\.md/);
  const outPath = join(dist, "work", "career", "index.html");
  if (existsSync(outPath)) {
    assert.doesNotMatch(
      readFileSync(outPath, "utf8"),
      /CANARY_SYMLINK_ESCAPE_9f8a7b6c/,
    );
  }
});

test("the route table names every page the build emits, in one order", () => {
  const dir = projectDir();
  projectSidecar(dir, "alpha", { META_YEAR: "2024" });
  const dist = mkdtempSync(join(tmpdir(), "routes-dist-"));

  assert.equal(
    shellIn(routes, "route_records address indexable", {
      META_DIR: dir,
      DIST: dist,
    }),
    `${[
      "/\u001ftrue",
      "/work/projects/\u001ftrue",
      "/work/\u001ffalse",
      "/work/games/\u001ftrue",
      "/work/sound/\u001ftrue",
      "/work/hardware/\u001ftrue",
      "/work/software/\u001ftrue",
      "/work/articles/\u001ftrue",
      "/work/career/\u001ftrue",
      "/work/career/experience/\u001ftrue",
      "/work/career/volunteering/\u001ftrue",
      "/work/career/education/\u001ftrue",
      "/work/career/skills/\u001ftrue",
      "/about/\u001ftrue",
      "/now/\u001ftrue",
      "/404/\u001ffalse",
      "/projects/alpha/\u001ftrue",
    ].join("\n")}\n`,
  );
});

test("a route record carries what renders it, and an article has no page route", () => {
  const dir = projectDir();
  projectSidecar(dir, "alpha", { META_YEAR: "2024" });
  projectSidecar(dir, "article", {
    META_YEAR: "2026",
    META_CATEGORY: "articles",
    META_PUBLICATION: "'https://example.com/article'",
  });
  const dist = mkdtempSync(join(tmpdir(), "routes-render-"));

  assert.equal(
    shellIn(routes, "route_records kind layout argument source", {
      META_DIR: dir,
      DIST: dist,
    }),
    `${[
      "layout\u001fhome\u001f\u001f",
      "layout\u001fwork\u001f\u001f",
      "layout\u001fredirect\u001f/work/projects/\u001f",
      "layout\u001fwork\u001fgames\u001f",
      "layout\u001fwork\u001fsound\u001f",
      "layout\u001fwork\u001fhardware\u001f",
      "layout\u001fwork\u001fsoftware\u001f",
      "layout\u001fwork\u001farticles\u001f",
      "layout\u001fcareer\u001f\u001f",
      "layout\u001fcareer\u001fexperience\u001f",
      "layout\u001fcareer\u001fvolunteering\u001f",
      "layout\u001fcareer\u001feducation\u001f",
      "layout\u001fcareer\u001fskills\u001f",
      "layout\u001fabout\u001f\u001f",
      "layout\u001fnow\u001f\u001f",
      "layout\u001f404\u001f\u001f",
      `project\u001f\u001f\u001f${join(dist, "post", "alpha.html")}`,
    ].join("\n")}\n`,
  );
});

test("a route's output is its address under the dist tree", () => {
  const dir = projectDir();
  projectSidecar(dir, "alpha");
  const dist = mkdtempSync(join(tmpdir(), "routes-output-"));

  assert.equal(
    shellIn(routes, "route_records address output", {
      META_DIR: dir,
      DIST: dist,
    }),
    `${[
      `/\u001f${join(dist, "index.html")}`,
      `/work/projects/\u001f${join(dist, "work", "projects", "index.html")}`,
      `/work/\u001f${join(dist, "work", "index.html")}`,
      `/work/games/\u001f${join(dist, "work", "games", "index.html")}`,
      `/work/sound/\u001f${join(dist, "work", "sound", "index.html")}`,
      `/work/hardware/\u001f${join(dist, "work", "hardware", "index.html")}`,
      `/work/software/\u001f${join(dist, "work", "software", "index.html")}`,
      `/work/articles/\u001f${join(dist, "work", "articles", "index.html")}`,
      `/work/career/\u001f${join(dist, "work", "career", "index.html")}`,
      `/work/career/experience/\u001f${join(dist, "work", "career", "experience", "index.html")}`,
      `/work/career/volunteering/\u001f${join(dist, "work", "career", "volunteering", "index.html")}`,
      `/work/career/education/\u001f${join(dist, "work", "career", "education", "index.html")}`,
      `/work/career/skills/\u001f${join(dist, "work", "career", "skills", "index.html")}`,
      `/about/\u001f${join(dist, "about", "index.html")}`,
      `/now/\u001f${join(dist, "now", "index.html")}`,
      `/404/\u001f${join(dist, "404", "index.html")}`,
      `/projects/alpha/\u001f${join(dist, "projects", "alpha", "index.html")}`,
    ].join("\n")}\n`,
  );
});

test("a layout route's address comes from the route table", () => {
  const dist = mkdtempSync(join(tmpdir(), "routes-address-"));

  assert.equal(
    shellIn(routes, "route_address work games", { DIST: dist }),
    "/work/games/",
  );
  assert.equal(
    shellIn(routes, "route_address career", { DIST: dist }),
    "/work/career/",
  );
  assert.throws(() =>
    shellIn(routes, "route_address nonsense", { DIST: dist }),
  );
});

test("a project page asks the route table for its address and indexability", () => {
  const dir = projectDir();
  projectSidecar(dir, "alpha");
  const dist = mkdtempSync(join(tmpdir(), "routes-project-"));

  assert.equal(
    shellIn(routes, "project_route alpha address indexable", {
      META_DIR: dir,
      DIST: dist,
    }),
    "/projects/alpha/\u001ftrue\n",
  );
});

test("repeated route_address calls resolve from cache without re-reading vocabulary or spawning external tools", () => {
  const vocab = mkdtempSync(join(tmpdir(), "routes-cache-vocab-"));
  writeFileSync(join(vocab, "categories"), "games=Games\nsound=Sound\n");
  writeFileSync(
    join(vocab, "career-sections"),
    "experience=Experience\nskills=Skills\n",
  );

  const output = shellIn(
    routes,
    `set -euo pipefail
rm -f "${vocab}/categories" "${vocab}/career-sections"
PATH=""
layout_route_records() { echo "unexpected layout_route_records call" >&2; return 1; }
route_output() { echo "unexpected route_output call" >&2; return 1; }
printf '%s\\n' \\
  "$(route_address home)" \\
  "$(route_address work)" \\
  "$(route_address work games)" \\
  "$(route_address work sound)" \\
  "$(route_address career)" \\
  "$(route_address career experience)" \\
  "$(route_address career skills)" \\
  "$(route_address about)" \\
  "$(route_address now)" \\
  "$(route_address 404)"`,
    { VOCABULARY_DIR: vocab },
  );

  assert.equal(
    output,
    `${[
      "/",
      "/work/projects/",
      "/work/games/",
      "/work/sound/",
      "/work/career/",
      "/work/career/experience/",
      "/work/career/skills/",
      "/about/",
      "/now/",
      "/404/",
    ].join("\n")}\n`,
  );

  const unknownLayout = spawnSync(
    "bash",
    [
      "-c",
      'set -euo pipefail; source "$1"; PATH=""; route_address nonsense',
      "_",
      routes,
    ],
    { cwd: root, encoding: "utf8" },
  );
  assert.notEqual(unknownLayout.status, 0);
  assert.equal(unknownLayout.stderr, "error: no route for layout 'nonsense'\n");

  const unknownArg = spawnSync(
    "bash",
    [
      "-c",
      'set -euo pipefail; source "$1"; PATH=""; route_address work nonsense',
      "_",
      routes,
    ],
    { cwd: root, encoding: "utf8" },
  );
  assert.notEqual(unknownArg.status, 0);
  assert.equal(
    unknownArg.stderr,
    "error: no route for layout 'work' with argument 'nonsense'\n",
  );
});

test("changing vocabulary_dir invalidates and rebuilds the layout route cache", () => {
  const dirA = mkdtempSync(join(tmpdir(), "routes-vocab-a-"));
  const dirB = mkdtempSync(join(tmpdir(), "routes-vocab-b-"));
  writeFileSync(join(dirA, "categories"), "games=Games\n");
  writeFileSync(join(dirA, "career-sections"), "experience=Experience\n");
  writeFileSync(join(dirB, "categories"), "robotics=Robotics\n");
  writeFileSync(join(dirB, "career-sections"), "talks=Talks\n");

  const output = shellIn(
    routes,
    `set -euo pipefail
PATH=""
printf '%s\\n' "$(route_address work games)"
vocabulary_dir="${dirB}"
printf '%s\\n' "$(route_address work robotics)"
printf '%s\\n' "$(route_address career talks)"
if route_address work games 2>/dev/null; then
  echo "stale route survived" >&2
  exit 1
fi`,
    { VOCABULARY_DIR: dirA },
  );

  assert.equal(output, "/work/games/\n/work/robotics/\n/work/career/talks/\n");
});

test("layout_route_records skips output resolution when output is not requested and handles empty vocabularies under set -u", () => {
  const emptyVocab = mkdtempSync(join(tmpdir(), "routes-empty-vocab-"));
  writeFileSync(join(emptyVocab, "categories"), "# no categories\n\n");
  writeFileSync(join(emptyVocab, "career-sections"), "# no sections\n");

  const output = shellIn(
    routes,
    `set -euo pipefail
unset DIST
PATH=""
route_output() { echo "unexpected route_output call" >&2; return 1; }
layout_route_records address layout argument`,
    { VOCABULARY_DIR: emptyVocab },
  );

  assert.equal(
    output,
    `${[
      "/\u001fhome\u001f",
      "/work/projects/\u001fwork\u001f",
      "/work/\u001fredirect\u001f/work/projects/",
      "/work/career/\u001fcareer\u001f",
      "/about/\u001fabout\u001f",
      "/now/\u001fnow\u001f",
      "/404/\u001f404\u001f",
    ].join("\n")}\n`,
  );
});

// The page head takes raw text and owns composition and escaping, so these
// tests cross page_open rather than reading seven layouts' conventions.
function pageHead(script, extraEnv = {}) {
  return shellIn(shellModule, script, {
    SITE_ROOT: root,
    SITE_HOST: "https://example.com",
    DIST: join(tmpdir(), "page-head-dist"),
    IDENTITY_FILE: join(root, "tests", "fixtures", "site", "identity.sh"),
    ...extraEnv,
  });
}

test("a page head composes the site suffix, and a site-name title stands alone", () => {
  const page = pageHead(`page_open "A & B" home "Guns & roses" /about/ true`);
  assert.match(page, /<title>A &amp; B, Example Site<\/title>/);
  assert.match(page, /<meta property="og:title" content="A &amp; B">/);
  assert.match(page, /<meta name="description" content="Guns &amp; roses">/);
  assert.match(
    page,
    /<link rel="canonical" href="https:\/\/example\.com\/about\/">/,
  );

  const home = pageHead(`page_open "Example Site" home "Test Tagline" / true`);
  assert.match(home, /<title>Example Site<\/title>/);
  assert.match(home, /<meta property="og:title" content="Example Site">/);
});

test("a non-indexable page claims no address and asks not to be indexed", () => {
  const page = pageHead(
    `page_open "404, page not found" "" "That page does not exist." /404/ false`,
  );
  assert.doesNotMatch(page, /rel="canonical"/);
  assert.doesNotMatch(page, /property="og:url"/);
  assert.match(page, /<meta name="robots" content="noindex">/);
});

test("a page head escapes HTML metacharacters in canonical and og:url addresses", () => {
  const page = pageHead(
    `page_open "Canary" work "Canary description" '/work/a" data-canary="1&<b>/' true`,
  );
  assert.match(
    page,
    /<link rel="canonical" href="https:\/\/example\.com\/work\/a&quot; data-canary=&quot;1&amp;&lt;b&gt;\/">/,
  );
  assert.match(
    page,
    /<meta property="og:url" content="https:\/\/example\.com\/work\/a&quot; data-canary=&quot;1&amp;&lt;b&gt;\/">/,
  );
  assert.equal(
    page.includes('data-canary="1'),
    false,
    "canonical and og:url must not allow attribute injection",
  );
});

test("page_open emits standard /assets/ links even when ASSET_BASE or STYLESHEET is set", () => {
  const page = pageHead(`page_open "Example Site" home "Test Tagline" / true`, {
    ASSET_BASE: "/custom-assets",
    STYLESHEET: "/custom-assets/custom.css",
  });
  assert.match(
    page,
    /<meta property="og:image" content="https:\/\/example\.com\/assets\/sky-poster\.png">/,
  );
  assert.match(
    page,
    /<meta name="twitter:image" content="https:\/\/example\.com\/assets\/sky-poster\.png">/,
  );
  assert.match(
    page,
    /<link rel="icon" href="\/assets\/favicon\.png" type="image\/png">/,
  );
  assert.match(
    page,
    /<link rel="preload" href="\/assets\/fonts\/CommitMonoV143-VF\.woff2" as="font" type="font\/woff2" crossorigin>/,
  );
  assert.match(page, /<link rel="stylesheet" href="\/assets\/reset\.css">/);
  assert.match(page, /<link rel="stylesheet" href="\/assets\/site\.css">/);
  assert.match(
    page,
    /<noscript><img class="sky-poster" src="\/assets\/sky-poster\.svg" alt="" width="1440" height="900"><\/noscript>/,
  );
  assert.doesNotMatch(page, /\/custom-assets/);
});

test("a page head emits modulepreload links under /assets/ for the shared static modules only", () => {
  const expected = [
    "nav.js",
    "sky-birds.mjs",
    "sky-config.mjs",
    "sky-core.mjs",
    "sky-field.mjs",
    "sky-stars.mjs",
    "sky-tone.mjs",
    "sky.js",
    "theme-core.mjs",
    "theme.js",
    "wheel-core.mjs",
  ];

  const defaultPage = pageHead(`page_open "Home" home "Tagline" / true`);
  const defaultHead = defaultPage.match(/<head>([\s\S]*?)<\/head>/)?.[1] ?? "";
  const defaultPreloads = [
    ...defaultHead.matchAll(
      /<link rel="modulepreload" href="\/assets\/([^"]+)">/g,
    ),
  ].map((match) => match[1]);
  assert.deepEqual([...defaultPreloads].sort(), expected);

  const leversPage = pageHead(`page_open "Home" home "Tagline" / true`, {
    SKY_LEVERS: "1",
  });
  const leversHead = leversPage.match(/<head>([\s\S]*?)<\/head>/)?.[1] ?? "";
  const leversPreloads = [
    ...leversHead.matchAll(
      /<link rel="modulepreload" href="\/assets\/([^"]+)">/g,
    ),
  ].map((match) => match[1]);
  assert.deepEqual([...leversPreloads].sort(), expected);
  assert.doesNotMatch(
    leversHead,
    /sky-levers\.mjs|sky-renderer\.mjs|sky-webgl\.mjs/,
    "head never preloads lazy renderers or dev levers",
  );
});

function envWithoutSiteHost(extra = {}) {
  const env = { ...process.env, ...extra };
  delete env.SITE_HOST;
  return env;
}

test("shell_head requires SITE_HOST even when BLOG_HOST is set", () => {
  const result = spawnSync(
    "bash",
    [
      "-c",
      'source "$1"\nshell_head "Title" "Description" /about/ true',
      "modules-test",
      shellModule,
    ],
    {
      cwd: root,
      encoding: "utf8",
      env: envWithoutSiteHost({
        SITE_ROOT: root,
        DIST: join(tmpdir(), "page-head-dist"),
        IDENTITY_FILE: join(root, "tests", "fixtures", "site", "identity.sh"),
        BLOG_HOST: "https://legacy.example",
      }),
    },
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /error: SITE_HOST is required to address a page/);
  assert.doesNotMatch(result.stderr, /BLOG_HOST/);
});

test("layouts/redirect.sh requires SITE_HOST even when BLOG_HOST is set", () => {
  const result = spawnSync(
    "bash",
    [join(root, "layouts", "redirect.sh"), "/old/", "false", "/new/"],
    {
      cwd: root,
      encoding: "utf8",
      env: envWithoutSiteHost({
        SITE_ROOT: root,
        BLOG_HOST: "https://legacy.example",
      }),
    },
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /error: SITE_HOST is required to address a page/);
  assert.doesNotMatch(result.stderr, /BLOG_HOST/);
});

test("scripts/sitemap.sh requires SITE_HOST even when BLOG_HOST is set", () => {
  const dist = mkdtempSync(join(tmpdir(), "sitemap-no-host-dist-"));
  const metaDir = mkdtempSync(join(tmpdir(), "sitemap-no-host-meta-"));
  const result = spawnSync("bash", [join(root, "scripts", "sitemap.sh")], {
    cwd: root,
    encoding: "utf8",
    env: envWithoutSiteHost({
      SITE_ROOT: root,
      DIST: dist,
      META_DIR: metaDir,
      BLOG_HOST: "https://legacy.example",
    }),
  });
  assert.notEqual(result.status, 0);
  assert.match(
    result.stderr,
    /error: SITE_HOST is required to write the sitemap/,
  );
  assert.doesNotMatch(result.stderr, /BLOG_HOST/);
});

function renderFilterBar(script, env = {}) {
  return shellIn(tabsModule, `source "${lib}"\nsource "${routes}"\n${script}`, {
    SITE_ROOT: root,
    VOCABULARY_DIR: vocabularyDir,
    DIST: join(tmpdir(), "filter-bar-dist"),
    ...env,
  });
}

test("filter_bar marks All current when active is empty or omitted", () => {
  const expected =
    '        <nav aria-label="Categories">\n' +
    '          <ul class="filters">\n' +
    '            <li><a href="/work/projects/" aria-current="page">All</a></li>\n' +
    '            <li><a href="/work/games/">Games</a></li>\n' +
    '            <li><a href="/work/sound/">Sound</a></li>\n' +
    "          </ul>\n" +
    "        </nav>\n";

  assert.equal(
    renderFilterBar(`filter_bar "Categories" work categories ""`),
    expected,
  );
  assert.equal(
    renderFilterBar(`filter_bar "Categories" work categories`),
    expected,
  );
});

test("filter_bar marks the matching item current when active is set", () => {
  const html = renderFilterBar(
    `filter_bar "Career sections" career career-sections skills`,
  );
  assert.equal(
    html,
    '        <nav aria-label="Career sections">\n' +
      '          <ul class="filters">\n' +
      '            <li><a href="/work/career/">All</a></li>\n' +
      '            <li><a href="/work/career/experience/">Experience</a></li>\n' +
      '            <li><a href="/work/career/skills/" aria-current="page">Skills</a></li>\n' +
      "          </ul>\n" +
      "        </nav>\n",
  );
});

test("filter_bar escapes HTML metacharacters in aria-label and labels", () => {
  const dir = mkdtempSync(join(tmpdir(), "filter-bar-escape-"));
  writeFileSync(
    join(dir, "categories"),
    'games=Games & <span data-canary="1">Fun</span>\n',
  );
  writeFileSync(join(dir, "career-sections"), "experience=Experience\n");
  const html = renderFilterBar(`filter_bar 'Cat & "More"' work categories ""`, {
    VOCABULARY_DIR: dir,
  });
  assert.match(html, /<nav aria-label="Cat &amp; &quot;More&quot;">/);
  assert.match(
    html,
    /<li><a href="\/work\/games\/">Games &amp; &lt;span data-canary=&quot;1&quot;&gt;Fun&lt;\/span&gt;<\/a><\/li>/,
  );
});

test("filter_bar returns non-zero when route_address fails", () => {
  assert.throws(() =>
    renderFilterBar(`filter_bar "Unknown" nonsense categories ""`),
  );
  assert.throws(() =>
    renderFilterBar(
      `route_address() { [[ \${2:-} == sound ]] && return 1; printf '/work/%s/\\n' "\${2:-projects}"; }\nfilter_bar "Categories" work categories ""`,
    ),
  );
});

test("guarded helper scripts are idempotent when sourced twice under set -euo pipefail", () => {
  const cases = [
    {
      name: "frontmatter.sh",
      script: "scripts/frontmatter.sh",
      check: `frontmatter_records <(printf -- '---\\ntitle: Hello\\n---\\n')`,
      expected: "scalar\ttitle\tHello\n",
    },
    {
      name: "lib.sh",
      script: "scripts/lib.sh",
      check: `html_escape 'a & b'`,
      expected: "a &amp; b",
    },
    {
      name: "projects.sh",
      script: "scripts/projects.sh",
      check: `project_known_field title && echo ok`,
      expected: "ok\n",
    },
    {
      name: "routes.sh",
      script: "scripts/routes.sh",
      check: `route_known_field address && echo ok`,
      expected: "ok\n",
    },
    {
      name: "career.sh",
      script: "scripts/career.sh",
      check: `month_label 2026-04`,
      expected: "April",
    },
  ];

  for (const { name, script, check, expected } of cases) {
    const out = execFileSync(
      "bash",
      [
        "-c",
        `set -euo pipefail\nsource "$1"\nsource "$1"\n${check}`,
        "modules-test",
        script,
      ],
      { cwd: root, encoding: "utf8" },
    );
    assert.equal(out, expected, `${name} works after sourcing twice`);
  }

  // Verify the include guard short-circuits on a second source rather than
  // re-evaluating top-level initialization.
  const vocabOut = execFileSync(
    "bash",
    [
      "-c",
      `set -euo pipefail
VOCABULARY_DIR=/first/vocab
source "$1"
VOCABULARY_DIR=/second/vocab
source "$1"
printf '%s' "$vocabulary_dir"`,
      "modules-test",
      "scripts/lib.sh",
    ],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(vocabOut, "/first/vocab");
});
