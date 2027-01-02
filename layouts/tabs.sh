#!/usr/bin/env bash
# The Work tab bar and filter bar helpers. Projects, Career, and their filtered
# routes are ordinary links with the current page marked — not ARIA tablists —
# so each view survives a new tab, a shared URL and a browser without JavaScript.
set -euo pipefail

tab_bar() {
  local current=${1:-projects}
  local projects_href career_href
  projects_href=$(route_address work) || return 1
  career_href=$(route_address career) || return 1
  printf '        <nav class="tab-bar" aria-label="Work sections">\n'
  printf '          <ul>\n'
  printf '            <li><a href="%s"%s>Projects</a></li>\n' \
    "$projects_href" "$(current_page_attr "$current" projects)"
  printf '            <li><a href="%s"%s>Career</a></li>\n' \
    "$career_href" "$(current_page_attr "$current" career)"
  printf '          </ul>\n'
  printf '        </nav>\n'
}

filter_bar() {
  local aria_label=$1 route_layout=$2 domain=$3 active=${4:-}
  local all_href words name item_href label
  all_href=$(route_address "$route_layout") || return 1
  words=$(vocabulary_words "$domain") || return 1
  printf '        <nav aria-label="%s">\n' "$(html_escape "$aria_label")"
  printf '          <ul class="filters">\n'
  printf '            <li><a href="%s"%s>All</a></li>\n' \
    "$(html_escape "$all_href")" "$(current_page_attr "" "$active")"
  while IFS= read -r name; do
    [[ -n $name ]] || continue
    item_href=$(route_address "$route_layout" "$name") || return 1
    label=$(vocabulary_label "$domain" "$name") || return 1
    printf '            <li><a href="%s"%s>%s</a></li>\n' \
      "$(html_escape "$item_href")" \
      "$(current_page_attr "$name" "$active")" \
      "$(html_escape "$label")"
  done <<< "$words"
  printf '          </ul>\n'
  printf '        </nav>\n'
}
