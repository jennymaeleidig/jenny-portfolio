#!/usr/bin/env bash
# The public career tab: the narrow record from content/career. Experience,
# volunteering, education and skills are each a stack of native <details>
# disclosures, so the summaries read as an index and the record opens without
# JavaScript. The whole record is one page; each section also has its own route
# behind the filter bar, the same shape as the project categories.
#
# Source (reference for the form, not the words):
#   Andreas Kruszakin, "andreas.vision", https://andreas.vision/
# Work notes paired with the reasoning behind them, specific and first person.
# The site states no licence, so none is assumed: read it, paraphrase nothing
# long, and quote no prose. A living site, so the locator is the URL.
set -euo pipefail

: "${SITE_ROOT:?SITE_ROOT is required}"

# shellcheck source=/dev/null
source "$SITE_ROOT/scripts/lib.sh"
# shellcheck source=/dev/null
source "$SITE_ROOT/scripts/career.sh"
# shellcheck source=/dev/null
source "$SITE_ROOT/layouts/shell.sh"
# shellcheck source=/dev/null
source "$SITE_ROOT/layouts/tabs.sh"

career_dir=${CAREER_DIR:-"$SITE_ROOT/content/career"}

route=${1:?a route is required}
indexable=${2:?an indexable flag is required}
section=${3:-}
if [[ -n $section ]] && ! vocabulary_has career-sections "$section"; then
  echo "error: unknown career section '$section'" >&2
  exit 1
fi

# Resolve a path canonically (following symlinks) without requiring GNU realpath.
resolve_path() {
  local target=$1 dir base link hops=0
  while [[ -L $target ]]; do
    ((++hops <= 40)) || return 1
    link=$(readlink "$target") || return 1
    if [[ $link == /* ]]; then
      target=$link
    else
      target="$(dirname -- "$target")/$link"
    fi
  done
  dir=$(cd -P -- "$(dirname -- "$target")" 2>/dev/null && pwd -P) || return 1
  base=$(basename -- "$target")
  if [[ $dir == "/" ]]; then
    printf '/%s\n' "$base"
  else
    printf '%s/%s\n' "$dir" "$base"
  fi
}

# Verify that a career disclosure body file resolves to a regular .md file
# inside $career_dir before reading it.
validate_career_body_file() {
  local file=$1 resolved_dir resolved_file
  resolved_dir=$(cd -P -- "$career_dir" 2>/dev/null && pwd -P) || {
    echo "error: career directory does not exist: $career_dir" >&2
    return 1
  }
  resolved_file=$(resolve_path "$file") || {
    echo "error: invalid career body file: $file" >&2
    return 1
  }
  if [[ ! -f $resolved_file || $resolved_file != "$resolved_dir"/*.md ]]; then
    echo "error: career body file must be a regular .md file inside $career_dir: $file" >&2
    return 1
  fi
}

# One entry in the career record: the index line the reader scans, then
# location, dates and an optional note, then the entry's prose when it has a
# body. Education has no body, so it passes an empty body field.
career_disclosure() {
  local summary=$1 location=$2 dates=$3 note=$4 file=$5
  printf '          <details class="career-disclosure">\n'
  printf '            <summary>%s</summary>\n' "$(html_escape "$summary")"
  printf '            <p class="career-meta">'
  if [[ -n $location ]]; then
    printf '<span class="meta">%s</span> ' "$(html_escape "$location")"
  fi
  printf '<span class="career-dates">%s</span>' "$(html_escape "$dates")"
  if [[ -n $note ]]; then
    printf ' <span class="career-note">%s</span>' "$(html_escape "$note")"
  fi
  printf '</p>\n'
  if [[ -n $file ]]; then
    validate_career_body_file "$file" || return 1
    printf '            <div class="prose career-body">\n'
    markdown_body "$file"
    printf '            </div>\n'
  fi
  printf '          </details>\n'
}

# A skills group: the summary the reader scans, then the skills as a list,
# which CSS lays out in two columns when the sheet is wide enough for them.
career_group_open() {
  printf '          <details class="career-disclosure">\n'
  printf '            <summary>%s</summary>\n' "$(html_escape "$1")"
  printf '            <ul class="skill-list">\n'
}

career_group_close() {
  printf '            </ul>\n'
  printf '          </details>\n'
}

# One section's records, rendered by kind. The career module chooses the kind,
# groups the roles and the skills, reads each file once, and formats the
# dates; the layout only renders the record it is handed.
render_records() {
  local section=$1 kind first second third fourth fifth group_open=0 rows
  rows=$(career_section_records "$section" "$career_dir") || return 1
  while IFS=$'\037' read -r kind first second third fourth fifth; do
    case $kind in
      disclosure)
        if ((group_open)); then
          career_group_close
          group_open=0
        fi
        career_disclosure "$first" "$second" "$third" "$fourth" "$fifth"
        ;;
      group)
        if ((group_open)); then
          career_group_close
        fi
        career_group_open "$first"
        group_open=1
        ;;
      item)
        printf '              <li>%s</li>\n' "$(html_escape "$first")"
        ;;
      *)
        echo "error: unknown career record '$kind'" >&2
        return 1
        ;;
    esac
  done <<< "$rows"
  if ((group_open)); then
    career_group_close
  fi
}

# One section's markup. The whole record names each section with a heading, and
# the rule that heading carries; a filtered route already carries that name as
# the page's own title, so it repeats neither the heading nor its rule and opens
# straight on the first disclosure.
render_section() {
  local name=$1 label label_html name_html
  label=$(vocabulary_label career-sections "$name") || return 1
  label_html=$(html_escape "$label")
  name_html=$(html_escape "$name")
  if [[ $section == "$name" ]]; then
    cat <<EOF
        <section class="career-section" aria-label="$label_html">
EOF
  else
    cat <<EOF
        <section class="career-section" aria-labelledby="career-$name_html">
          <h2 id="career-$name_html">$label_html</h2>
EOF
  fi
  render_records "$name"
  cat <<EOF
        </section>
EOF
}

if [[ -n $section ]]; then
  heading=$(vocabulary_label career-sections "$section")
  description="The $heading section of the career record."
else
  heading="Career"
  description="The career record: experience, volunteering, education and skills."
fi

tabs=$(tab_bar career) || exit 1
heading_html=$(html_escape "$heading")
page_open "$heading" work "$description" "$route" "$indexable"
cat <<EOF
        <h1>$heading_html</h1>
$tabs

        <nav aria-label="Career sections">
          <ul class="filters">
EOF

all_href=$(route_address career) || exit 1
printf '            <li><a href="%s"%s>All</a></li>\n' \
  "$(html_escape "$all_href")" "$(current_page_attr "" "$section")"
sections=$(vocabulary_words career-sections) || exit 1
while IFS= read -r name; do
  [[ -n $name ]] || continue
  section_href=$(route_address career "$name") || exit 1
  printf '            <li><a href="%s"%s>%s</a></li>\n' \
    "$(html_escape "$section_href")" \
    "$(current_page_attr "$name" "$section")" \
    "$(html_escape "$(vocabulary_label career-sections "$name")")"
done <<< "$sections"

cat <<EOF
          </ul>
        </nav>
EOF

while IFS= read -r name; do
  [[ -n $name ]] || continue
  if [[ -n $section && $section != "$name" ]]; then
    continue
  fi
  render_section "$name"
done <<< "$sections"

page_close
