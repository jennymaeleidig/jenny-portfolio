#!/usr/bin/env bash
# The catalogue: every project in one table, or one category's rows.
set -euo pipefail

# shellcheck source=/dev/null
source "$SITE_ROOT/scripts/lib.sh"
# shellcheck source=/dev/null
source "$SITE_ROOT/scripts/routes.sh"
# shellcheck source=/dev/null
source "$SITE_ROOT/layouts/shell.sh"
# shellcheck source=/dev/null
source "$SITE_ROOT/layouts/tabs.sh"

route=${1:?a route is required}
indexable=${2:?an indexable flag is required}
category=${3:-}
if [[ -n $category ]] && ! vocabulary_has categories "$category"; then
  echo "error: unknown category '$category'" >&2
  exit 1
fi

if [[ -n $category ]]; then
  heading=$(vocabulary_label categories "$category")
  description="Every project in the catalogue filed under $heading."
else
  # The route is /work/projects/, named for the tab the reader is on.
  heading="Projects"
  description="The catalogue: every project, pinned first, then newest, with its blurb, category and year."
fi

rows=$(
  href_html=''
  title_html=''
  category_html=''
  year_html=''
  while IFS=$'\037' read -r href title blurb row_category year; do
    _html_escape href_html "$href"
    _html_escape title_html "$title"
    _html_escape year_html "$year"
    printf '            <tr>\n'
    printf '              <td class="catalogue-title"><a href="%s">%s</a></td>\n' \
      "$href_html" "$title_html"
    printf '              <td class="catalogue-blurb">%s</td>\n' "$blurb"
    if [[ -z $category ]]; then
      _html_escape category_html "$(vocabulary_label categories "$row_category")"
      printf '              <td class="catalogue-category">%s</td>\n' "$category_html"
    fi
    printf '              <td class="meta">%s</td>\n' "$year_html"
    printf '            </tr>\n'
  done < <(project_row_records --category "$category" href title blurb category year)
)

tabs=$(tab_bar projects) || exit 1
heading_html=$(html_escape "$heading")
page_open "$heading" work "$description" "$route" "$indexable"
cat <<EOF
        <h1>$heading_html</h1>
$tabs
        <nav aria-label="Categories">
          <ul class="filters">
EOF

all_href=$(route_address work) || exit 1
printf '            <li><a href="%s"%s>All</a></li>\n' \
  "$(html_escape "$all_href")" "$(current_page_attr "" "$category")"
categories=$(vocabulary_words categories) || exit 1
while IFS= read -r name; do
  [[ -n $name ]] || continue
  category_href=$(route_address work "$name") || exit 1
  printf '            <li><a href="%s"%s>%s</a></li>\n' \
    "$(html_escape "$category_href")" \
    "$(current_page_attr "$name" "$category")" \
    "$(html_escape "$(vocabulary_label categories "$name")")"
done <<< "$categories"

cat <<EOF
          </ul>
        </nav>
        <table class="catalogue">
          <thead>
            <tr>
              <th scope="col">Project</th>
              <th scope="col">Blurb</th>
EOF

# Only the whole catalogue needs the category spelled out; on a category page
# every row is that category already.
if [[ -z $category ]]; then
  printf '              <th scope="col">Category</th>\n'
fi

cat <<EOF
              <th scope="col">Year</th>
            </tr>
          </thead>
          <tbody>
$rows
          </tbody>
        </table>
EOF
page_close
