#!/usr/bin/env bash
# The shared HTML shell. Sourced by the page layouts.

# The boot script and assets/theme-core.mjs carry the same two values.
theme_storage_key=theme
theme_dark=dark
# The shell escapes and composes with the shared helpers, so it reads them
# itself rather than relying on every caller to source lib.sh first.
# shellcheck source=/dev/null
source "$SITE_ROOT/scripts/lib.sh"
# shellcheck source=/dev/null
source "$SITE_ROOT/scripts/routes.sh"
# shellcheck source=/dev/null
source "$SITE_ROOT/scripts/identity.sh"

# The page head takes raw text: the title and description are composed and
# escaped here, once, and the route the build emitted the page at is an
# argument rather than ambient state. A layout never pre-escapes a title,
# appends the site suffix, or un-renders prose for a meta tag.
shell_head() {
  local raw_title=$1 raw_description=$2 route=$3 indexable=$4
  # The host the sitemap writes against, so a page's canonical URL and its
  # sitemap entry cannot disagree. A page with nowhere to point is a build
  # error, the same as a build with no host to write a sitemap for.
  local site=${SITE_HOST:-}
  if [[ -z $site ]]; then
    echo "error: SITE_HOST is required to address a page" >&2
    exit 1
  fi
  site=${site%/}
  if [[ -z $raw_title ]]; then
    echo "error: a page needs a title" >&2
    exit 1
  fi
  if [[ -z $raw_description ]]; then
    echo "error: a page needs a description" >&2
    exit 1
  fi
  if [[ -z $route ]]; then
    echo "error: a page needs the route it was emitted at" >&2
    exit 1
  fi
  case $indexable in
    true | false) ;;
    *)
      echo "error: indexable must be true or false, not '$indexable'" >&2
      exit 1
      ;;
  esac
  # The front page's title is the site name, so it stands alone; every other
  # page carries the site suffix. The share card shows the page's own title,
  # since og:site_name already names the site.
  local site_name
  site_name=$(identity_value SITE_NAME) || return 1
  local title
  if [[ $raw_title == "$site_name" ]]; then
    title=$raw_title
  else
    title="$raw_title, $site_name"
  fi
  _html_escape title "$title"
  local share_title
  _html_escape share_title "$raw_title"
  # A page's description is one line of prose: the tagline, an opening
  # paragraph, or a project's blurb, handed over raw and escaped once here.
  local description
  _html_escape description "$raw_description"
  local site_name_html
  _html_escape site_name_html "$site_name"
  # The share card is the poster's PNG pixels at the poster's pixel-grid size;
  # see scripts/post-build.sh. tests/assets.test.mjs reads the emitted PNG and
  # fails if these numbers drift from it.
  local share_width=720
  local share_height=450
  local share_alt="A pixelated cloud bank drifting across a blue sky."
  local image="$site/assets/sky-poster.png"
  local canonical=""

  # The 404 answers a URL that has no page, so it claims no address of its own
  # and asks not to be indexed instead.
  if [[ $indexable == true ]]; then
    canonical="$site$route"
  fi

  cat <<EOF
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <script>
      try {
        if (localStorage.getItem("$theme_storage_key") === "$theme_dark") {
          document.documentElement.dataset.theme = "$theme_dark";
        }
      } catch {}
      // Only a browser that can register a custom property interpolates the
      // theme tokens; without it, transitioning one would cut the page over at
      // the halfway mark instead of fading it.
      if (typeof CSS !== "undefined" && CSS.registerProperty) {
        document.documentElement.classList.add("theme-fades");
      }
    </script>
    <meta name="color-scheme" content="light">
    <title>$title</title>
    <meta name="description" content="$description">
    <meta property="og:site_name" content="$site_name_html">
    <meta property="og:title" content="$share_title">
    <meta property="og:description" content="$description">
    <meta property="og:type" content="website">
EOF

  if [[ -n $canonical ]]; then
    local canonical_html
    _html_escape canonical_html "$canonical"
    printf '    <link rel="canonical" href="%s">\n' "$canonical_html"
    printf '    <meta property="og:url" content="%s">\n' "$canonical_html"
  else
    printf '    <meta name="robots" content="noindex">\n'
  fi

  cat <<EOF
    <meta property="og:image" content="$image">
    <meta property="og:image:type" content="image/png">
    <meta property="og:image:width" content="$share_width">
    <meta property="og:image:height" content="$share_height">
    <meta property="og:image:alt" content="$share_alt">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="$share_title">
    <meta name="twitter:description" content="$description">
    <meta name="twitter:image" content="$image">
    <meta name="twitter:image:alt" content="$share_alt">
    <link rel="icon" href="/assets/favicon.png" type="image/png">
    <link rel="preload" href="/assets/fonts/CommitMonoV143-VF.woff2" as="font" type="font/woff2" crossorigin>
    <link rel="stylesheet" href="/assets/reset.css">
    <link rel="stylesheet" href="/assets/site.css">
    <link rel="modulepreload" href="/assets/sky.js">
    <link rel="modulepreload" href="/assets/theme.js">
    <link rel="modulepreload" href="/assets/layout-controller.mjs">
    <link rel="modulepreload" href="/assets/nav.js">
    <link rel="modulepreload" href="/assets/sky-controller.mjs">
    <link rel="modulepreload" href="/assets/theme-controller.mjs">
    <link rel="modulepreload" href="/assets/nav-controller.mjs">
    <link rel="modulepreload" href="/assets/sky-core.mjs">
    <link rel="modulepreload" href="/assets/theme-core.mjs">
    <link rel="modulepreload" href="/assets/wheel-core.mjs">
    <link rel="modulepreload" href="/assets/sky-config.mjs">
    <link rel="modulepreload" href="/assets/sky-field.mjs">
    <link rel="modulepreload" href="/assets/sky-birds.mjs">
    <link rel="modulepreload" href="/assets/sky-stars.mjs">
    <link rel="modulepreload" href="/assets/sky-tone.mjs">
  </head>
  <body$(sky_levers_attr)>
EOF
}

# Development only: a SKY_LEVERS=1 build marks the body and loads the tuning
# panel. Nothing reads either in a production build; see README.
sky_levers_attr() {
  if [[ ${SKY_LEVERS:-} == 1 ]]; then
    printf ' data-sky-levers'
  fi
}

shell_sheet_open() {
  local section=${1:-}
  local site_name site_name_html
  site_name=$(identity_value SITE_NAME) || return 1
  _html_escape site_name_html "$site_name"
  local home_href work_href about_href now_href
  home_href=$(route_address home) || return 1
  work_href=$(route_address work) || return 1
  about_href=$(route_address about) || return 1
  now_href=$(route_address now) || return 1
  cat <<EOF
    <div class="sheet">
      <a class="skip-link" href="#main-content">Skip to main content</a>
      <header class="site-header">
        <nav aria-label="Primary">
          <a href="$home_href"$(current_page_attr "$section" home)>$site_name_html</a>
          <a href="$work_href"$(current_page_attr "$section" work)>Work</a>
          <a href="$about_href"$(current_page_attr "$section" about)>About</a>
          <a href="$now_href"$(current_page_attr "$section" now)>Now</a>
        </nav>
        $(sky_toggle)
        $(palette_strip)
      </header>
      <main id="main-content" tabindex="-1">
EOF
}

shell_main_close() {
  local email email_html location location_escaped location_html=''
  email=$(identity_value EMAIL) || return 1
  location=$(identity_value LOCATION) || return 1
  _html_escape email_html "$email"
  if [[ -n $location ]]; then
    _html_escape location_escaped "$location"
    location_html="<span class=\"site-separator\" aria-hidden=\"true\">·</span><span class=\"site-location\">${location_escaped}</span>"
  fi
  printf '      </main>\n'
  # The footer pairs the email with the location, which stays plain text.
  cat <<EOF
      <footer class="site-footer"><a href="mailto:${email_html}">${email_html}</a>${location_html}$(palette_strip)$(sky_toggle)</footer>
      <div id="route-announcer" class="sr-only" role="status" aria-live="polite" aria-atomic="true"></div>
    </div>
EOF
}

# The palette strip: seven empty squares. site.css paints them in token
# order, so the colours stay in one place and the markup carries none. The
# strip is the theme control: clicking it swaps the palette, and its pressed
# state follows the theme boot script's choice.
palette_strip() {
  local _
  printf '<button class="palette-strip" type="button" aria-pressed="false" aria-label="Dark theme" title="Dark theme">'
  for _ in 1 2 3 4 5 6 7; do
    printf '<span></span>'
  done
  printf '</button>'
}

# The sky motion toggle: pauses or resumes the background sky canvas. Rendered
# hidden in markup so it stays absent when JavaScript is unavailable or when
# the sky falls back to its static poster; assets/sky.js reveals and syncs it.
sky_toggle() {
  local _
  printf '<span class="sky-toggle-row">'
  printf '<button class="sky-toggle" type="button" aria-pressed="false" aria-label="Pause sky animation" title="Pause sky animation" hidden><span class="sky-toggle-icon" aria-hidden="true"></span></button>'
  for _ in 2 3 4 5 6; do
    printf '<button class="sky-toggle" type="button" aria-pressed="false" aria-label="Pause sky animation" title="Pause sky animation" aria-hidden="true" tabindex="-1" hidden><span class="sky-toggle-icon" aria-hidden="true"></span></button>'
  done
  printf '</span>'
}

page_open() {
  local title=$1 section=${2:-} description=${3:-} route=${4:-} indexable=${5:?page_open needs an indexable flag}
  shell_head "$title" "$description" "$route" "$indexable"
  cat <<EOF
    <div class="sky" aria-hidden="true">
      <noscript><img class="sky-poster" src="/assets/sky-poster.svg" alt="" width="1440" height="900"></noscript>
      <canvas class="sky-canvas"></canvas>
    </div>
EOF
  shell_sheet_open "$section"
}

page_close() {
  shell_main_close
  cat <<EOF
    <script type="module" src="/assets/sky.js"></script>
    <script type="module" src="/assets/theme.js"></script>
EOF
  if [[ ${SKY_LEVERS:-} == 1 ]]; then
    printf '    <script type="module" src="/assets/sky-levers.mjs"></script>\n'
  fi
  cat <<EOF
    <script type="module" src="/assets/nav.js"></script>
  </body>
</html>
EOF
}
