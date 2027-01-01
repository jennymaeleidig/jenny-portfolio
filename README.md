# jenny-portfolio

My portfolio: a static site at `https://portfolio.jenny-page.online`.

## Writing content

Two formats, one per kind of file:

- [`docs/project.md`](docs/project.md) — `content/projects/<slug>.md`: its
  frontmatter, the required fields, the status and category vocabularies, and
  the body.
- [`docs/career.md`](docs/career.md) — `content/career/`: experience,
  volunteering, education and skills.

## Local development

Install the build dependencies:

```sh
# macOS
brew install cmark-gfm gawk gnu-sed grep coreutils

# Debian or Ubuntu
sudo apt-get install cmark-gfm
```

```sh
npm install  # ESLint, Prettier, Husky, lint-staged and the editor language servers

make build   # writes dist/, the same tree CI deploys
make dev     # writes dist/ with the sky tuning panel
make test    # builds into a temporary directory and checks the emitted files
make clean
```

Use `make build`, `make dev`, or `./scripts/build.sh` as the supported build
entry points rather than invoking `vendor/jenny/bin/jenny` directly.

Node.js 22.22.2 or newer is required for the tests and the tooling.

### Formatting

Prettier owns the formatting of Markdown, CSS, JavaScript and the config
files. Markdown frontmatter is written with single quotes, the house style, and
the build also reads the double-quoted scalars a formatter may produce, so a
save cannot break a link. Fenced examples in the docs are left as written. Run
it by hand with:

```sh
npm run format        # rewrite the tree
npm run format:check  # fail if anything is unformatted
```

### Linting

ESLint checks JavaScript and the ESM modules under `assets/`, `scripts/`
and `tests/` with browser and Node globals as appropriate. Run it by hand
with:

```sh
npm run lint      # report findings
npm run lint:fix  # apply fixes
```

### Git hooks

`npm install` activates Husky through the `prepare` script in `package.json`:

- `.husky/pre-commit` runs `npx lint-staged` (ESLint and Prettier on staged
  files) and `make build` on commit.
- `.husky/pre-push` runs `make test` on push.

Because these hooks build and test the site, committing and pushing require the
local build dependencies and Node.js version listed above.

### Theme

The palette strip in the header and footer switches between the light and dark
palettes. The choice is stored in `localStorage` under `theme`; light is the
default and the site does not follow `prefers-color-scheme`. The dark sky keeps
the clouds and adds stars in the clear band. `assets/sky-poster-dark.svg` is
the no-canvas fallback, while the share card stays the light poster.

### Build modes

There are two ways to build. `make dev` adds the sky's tuning panel and forces
the CPU sky renderer so tuning targets the canonical pure-JS core (see
[ADR 0007](docs/adr/0007-the-pure-sky-core-is-the-sky-canonical-reference.md));
use `make build` to test the production WebGL2 path. Content, routes, and CSS
are identical across both modes.

|                         | `make build` (production)                                       | `make dev` (development)                                                                                   |
| ----------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `dist/`                 | the tree CI deploys                                             | the same tree plus the panel                                                                               |
| sky renderer            | WebGL2, falling back to CPU on reduced motion or without WebGL2 | forced CPU renderer                                                                                        |
| `<body>`                | `<body>`                                                        | `<body data-sky-levers>` on `layouts/shell.sh` pages (plain `<body>` on redirects like `/work/index.html`) |
| script tag              | none                                                            | `/assets/sky-levers.mjs` on `layouts/shell.sh` pages (omitted on redirects like `/work/index.html`)        |
| `assets/sky-levers.mjs` | not emitted                                                     | emitted                                                                                                    |
| `globalThis.skyLevers`  | never published                                                 | published by `assets/sky.js`                                                                               |

```sh
make dev                      # dist/ with the panel
make dev DIST=/tmp/sky-dev    # ...somewhere else
```

### Launching with the panel

The output is static, so any file server will do. Build with the flag and point
a server at it:

```sh
make dev
python3 -m http.server -d dist 8000
```

Then open `http://localhost:8000/` in a browser.

### Vendored Jenny CLI

The site generator at `vendor/jenny/bin/jenny` is vendored from `hmngwy/jenny`
v1.2.5 (commit `624251884886dc22b50b2f909c5cd2f957425a86`) and keeps upstream
CLI behavior. Normal local builds should go through `make build`, `make dev`,
or `./scripts/build.sh`.

If you run or debug `vendor/jenny/bin/jenny` directly, note these five upstream
CLI caveats:

- **`jenny -h` requires `.blogrc`**: Flags are parsed only after `.blogrc` is
  sourced from the current directory; running `jenny -h` without `.blogrc`
  exits with code `1`.
- **Unknown flags exit with code `0`**: Unrecognized flags (such as `jenny -x`)
  match the catch-all usage branch, print usage, and exit with code `0` instead
  of reporting an error.
- **Undocumented subcommands**: `usage()` only lists single-letter flags and
  omits the `init`, `publish`, and `edit` subcommands defined in
  `vendor/jenny/share/jenny/lib/subcommands.sh`.
- **`-n` truncates `.bloglock` on disk**: Although its help text says it ignores
  `.bloglock` when building, `-n` executes `: > $BLOG_LOCK` and empties the
  file on disk.
- **`SUPPRESS_UTILS_WARN=1` must be set in the environment**: On macOS, the
  GNU-tools check runs (and exits `0` with a warning) before `.blogrc` is
  loaded, so adding `SUPPRESS_UTILS_WARN=1` to `.blogrc` has no effect—pass
  `SUPPRESS_UTILS_WARN=1` in the environment instead.

## Deployment

A push to `main` runs `.github/workflows/deploy.yml`: install, format check, lint, build, test, upload the Pages artifact, deploy. The workflow does not commit a `CNAME` file; the custom domain is configured in the repository's Pages settings.
