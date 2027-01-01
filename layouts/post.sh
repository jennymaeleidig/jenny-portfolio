#!/usr/bin/env bash
# jenny's page layout: one project, rendered from its staged markdown and sidecar.
set -euo pipefail

# shellcheck source=/dev/null
source "$SITE_ROOT/scripts/lib.sh"
# shellcheck source=/dev/null
source "$SITE_ROOT/scripts/routes.sh"
# shellcheck source=/dev/null
source "$SITE_ROOT/layouts/shell.sh"

slug=${POST_URL#/post/}
slug=${slug%.html}

facts=$(project_show "$slug" title category status year cover cover_width cover_height blurb_text)
IFS=$'\037' read -r raw_title raw_category raw_status raw_year cover cover_width cover_height blurb_text <<< "$facts"

title=$(html_escape "$raw_title")
category=$(html_escape "$(vocabulary_label categories "$raw_category")")
status=$(html_escape "$(vocabulary_label statuses "$raw_status")")
year=$(html_escape "$raw_year")

# A project page is the one route jenny renders rather than post-build.sh, so
# it asks the route table for its address and indexability instead of spelling
# either one here.
route_facts=$(project_route "$slug" address indexable)
IFS=$'\037' read -r route indexable <<< "$route_facts"
# The record hands over the blurb as plain text, so the layout never has to
# un-render the markup an earlier step produced.
page_open "$raw_title" work "$blurb_text" "$route" "$indexable"

cat <<EOF
        <article>
          <h1>$title</h1>
          <p class="meta">$category &middot; $year &middot; <span class="status">$status</span></p>
EOF

if [[ -n $cover ]]; then
  cover_size_attrs=
  if [[ -n $cover_width && -n $cover_height ]]; then
    cover_size_attrs=" width=\"$(html_escape "$cover_width")\" height=\"$(html_escape "$cover_height")\""
  fi
  cat <<EOF
          <figure class="cover"><img src="$(html_escape "$cover")" alt="$title cover"${cover_size_attrs} fetchpriority="high" decoding="async"></figure>
EOF
fi

cat <<EOF
          <div class="prose">
$POST_CONTENTS
          </div>
EOF

links=()
while IFS= read -r entry; do
  links+=("$entry")
done < <(project_links "$slug")

if ((${#links[@]})); then
  cat <<EOF
          <ul class="links ruled" aria-label="Links">
EOF
  for entry in "${links[@]}"; do
    IFS=$'\t' read -r link_title link_url <<< "$entry"
    printf '            <li><a href="%s">%s</a></li>\n' "$(html_escape "$link_url")" "$(html_escape "$link_title")"
  done
  printf '          </ul>\n'
fi

tags=()
while IFS= read -r tag; do
  tags+=("$tag")
done < <(project_tags "$slug")

if ((${#tags[@]})); then
  cat <<EOF
          <ul class="tags" aria-label="Tags">
EOF
  for tag in "${tags[@]}"; do
    printf '            <li>%s</li>\n' "$(html_escape "$tag")"
  done
  printf '          </ul>\n'
fi

cat <<EOF
        </article>
EOF
page_close
