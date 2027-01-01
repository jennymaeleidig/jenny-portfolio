#!/usr/bin/env bash
# The front page: the featured projects as cards on the character grid.
set -euo pipefail

: "${SITE_ROOT:?SITE_ROOT is required}"

# shellcheck source=/dev/null
source "$SITE_ROOT/scripts/lib.sh"
# shellcheck source=/dev/null
source "$SITE_ROOT/scripts/routes.sh"
# shellcheck source=/dev/null
source "$SITE_ROOT/layouts/shell.sh"

route=${1:?a route is required}
indexable=${2:?an indexable flag is required}
site_name=$(identity_value SITE_NAME) || exit 1
full_name=$(identity_value FULL_NAME) || exit 1
tagline=$(identity_value TAGLINE) || exit 1

# Render the featured cards directly from the unit-separated record stream so a
# project that is not featured never reaches the grid and no secondary delimiter
# is introduced.
cards=$(
  while IFS=$'\037' read -r href title blurb category year featured; do
    [[ $featured == true ]] || continue
    printf '          <li class="card">\n'
    printf '            <a href="%s">%s</a>\n' "$(html_escape "$href")" "$(html_escape "$title")"
    printf '            <p class="meta">%s &middot; %s</p>\n' \
      "$(html_escape "$(vocabulary_label categories "$category")")" "$(html_escape "$year")"
    if [[ -n $blurb ]]; then
      printf '            <div class="card-blurb">%s</div>\n' "$blurb"
    fi
    printf '          </li>\n'
  done < <(project_row_records href title blurb category year featured)
)

page_open "$site_name" home "$full_name — $tagline." "$route" "$indexable"
cat <<EOF
        <h1>$(html_escape "$site_name")</h1>
        <p class="lede">$(html_escape "$tagline")</p>
        <ul class="grid featured">
EOF

if [[ -n $cards ]]; then
  printf '%s\n' "$cards"
fi

cat <<EOF
        </ul>
EOF
page_close
