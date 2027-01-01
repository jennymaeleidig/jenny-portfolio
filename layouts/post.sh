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

facts=$(project_show "$slug" title category status year cover blurb_text)
IFS=$'\037' read -r raw_title raw_category raw_status raw_year cover blurb_text <<< "$facts"

title=''
category=''
status=''
year=''
cover_html=''
link_url_html=''
link_title_html=''
tag_html=''
_html_escape title "$raw_title"
_html_escape category "$raw_category"
_html_escape status "$(vocabulary_label statuses "$raw_status")"
_html_escape year "$raw_year"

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
  _html_escape cover_html "$cover"
  cat <<EOF
          <figure class="cover"><img src="$cover_html" alt="$title cover"></figure>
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
    _html_escape link_url_html "$link_url"
    _html_escape link_title_html "$link_title"
    printf '            <li><a href="%s">%s</a></li>\n' "$link_url_html" "$link_title_html"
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
    _html_escape tag_html "$tag"
    printf '            <li>%s</li>\n' "$tag_html"
  done
  printf '          </ul>\n'
fi

cat <<EOF
        </article>
EOF
page_close
