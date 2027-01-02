#!/usr/bin/env bash
# A project's staged facts, read by name.
#
# stage.sh writes one sidecar per project; that sidecar is this module's
# storage, not a caller's interface. A layout asks for the facts it prints and
# never sources the sidecar or names a META_ variable. The catalogue order
# lives here too, because it is part of what a project record is: pinned
# projects first, then by year, newest first, with the slug breaking ties.
#
# A row's fields are joined with the unit separator rather than a tab: a
# project may omit a middle field (no cover, no order), and bash's `read`
# collapses consecutive tab delimiters. Links are a title<TAB>url record
# stream, as ADR-0002 requires; stage.sh refuses a title containing a tab, so
# the tab is the link's own field boundary.

if [[ -n ${_PROJECTS_SH_LOADED:-} ]]; then
  return 0
fi
_PROJECTS_SH_LOADED=1

# shellcheck source=/dev/null
source "$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

# Whether a field is part of the record. Lists have their own accessors.
project_known_field() {
  case $1 in
    slug | title | blurb | blurb_text | year | status | category | cover | cover_width | cover_height | order | publication | featured | publishable)
      return 0
      ;;
    links | tags)
      echo "error: '$1' is a record stream; use project_$1 <slug>" >&2
      return 1
      ;;
    *)
      echo "error: unknown project field '$1'" >&2
      return 1
      ;;
  esac
}

# One field of an already-sourced sidecar. The caller has checked the name.
project_field_value() {
  case $1 in
    slug) printf '%s' "${META_SLUG:-}" ;;
    title) printf '%s' "${META_TITLE:-}" ;;
    blurb) printf '%s' "${META_BLURB:-}" ;;
    blurb_text) printf '%s' "${META_BLURB_TEXT:-}" ;;
    year) printf '%s' "${META_YEAR:-}" ;;
    status) printf '%s' "${META_STATUS:-}" ;;
    category) printf '%s' "${META_CATEGORY:-}" ;;
    cover) printf '%s' "${META_COVER:-}" ;;
    cover_width) printf '%s' "${META_COVER_WIDTH:-}" ;;
    cover_height) printf '%s' "${META_COVER_HEIGHT:-}" ;;
    order) printf '%s' "${META_ORDER:-}" ;;
    publication) printf '%s' "${META_PUBLICATION:-}" ;;
    featured) printf '%s' "${META_FEATURED:-}" ;;
    publishable)
      if [[ ${META_CATEGORY:-} == articles ]]; then
        printf 'false'
      else
        printf 'true'
      fi
      ;;
  esac
}

# Emit every project in catalogue order, one row of the named fields joined
# with the unit separator. A caller names what it prints; it never learns the
# sidecar's shape.
project_records() {
  local -a cols=()
  local field
  for field in "$@"; do
    case $field in
      slug) cols+=(0) ;;
      title) cols+=(1) ;;
      blurb) cols+=(2) ;;
      blurb_text) cols+=(3) ;;
      year) cols+=(4) ;;
      status) cols+=(5) ;;
      category) cols+=(6) ;;
      cover) cols+=(7) ;;
      cover_width) cols+=(8) ;;
      cover_height) cols+=(9) ;;
      order) cols+=(10) ;;
      publication) cols+=(11) ;;
      featured) cols+=(12) ;;
      publishable) cols+=(13) ;;
      *)
        project_known_field "$field" || return 1
        ;;
    esac
  done

  local n_cols=${#cols[@]}
  ((n_cols > 0)) || return 0

  local had_nullglob=0
  shopt -q nullglob && had_nullglob=1
  shopt -s nullglob
  local -a metas=("$META_DIR"/*.sh)
  ((had_nullglob)) || shopt -u nullglob

  ((${#metas[@]} > 0)) || return 0

  local index="$META_DIR/.catalogue.usv"
  local use_index=0 meta
  if [[ -f $index ]]; then
    use_index=1
    for meta in "${metas[@]}"; do
      if [[ $meta -nt $index ]]; then
        use_index=0
        break
      fi
    done
  fi

  local sep=$'\037' line i
  local -a row

  if ((use_index)); then
    while IFS=$'\037' read -r -a row; do
      ((${#row[@]} > 0)) || continue
      line=${row[${cols[0]}]:-}
      for ((i = 1; i < n_cols; i++)); do
        line+="${sep}${row[${cols[i]}]:-}"
      done
      printf '%s\n' "$line"
    done < "$index"
    return 0
  fi

  # Fallback when the staged index is missing or older than any sidecar:
  # source each sidecar in-process with local META_* variables, project fields
  # directly without per-field subshells, and sort once.
  local META_SLUG META_TITLE META_BLURB META_BLURB_TEXT META_YEAR META_STATUS
  local META_CATEGORY META_COVER META_COVER_WIDTH META_COVER_HEIGHT
  local META_ORDER META_PUBLICATION META_FEATURED
  # shellcheck disable=SC2034 # localized so sourcing sidecars does not leak into caller scope
  local -a META_TAGS META_LINKS
  local pinned sort_order publishable

  for meta in "${metas[@]}"; do
    META_SLUG=
    META_TITLE=
    META_BLURB=
    META_BLURB_TEXT=
    META_YEAR=
    META_STATUS=
    META_CATEGORY=
    META_COVER=
    META_COVER_WIDTH=
    META_COVER_HEIGHT=
    META_ORDER=
    META_PUBLICATION=
    META_FEATURED=
    # shellcheck source=/dev/null
    source "$meta"
    pinned=1
    sort_order=0
    if [[ -n $META_ORDER ]]; then
      pinned=0
      sort_order=$META_ORDER
    fi
    if [[ $META_CATEGORY == articles ]]; then
      publishable=false
    else
      publishable=true
    fi
    row=(
      "$META_SLUG"
      "$META_TITLE"
      "$META_BLURB"
      "$META_BLURB_TEXT"
      "$META_YEAR"
      "$META_STATUS"
      "$META_CATEGORY"
      "$META_COVER"
      "$META_COVER_WIDTH"
      "$META_COVER_HEIGHT"
      "$META_ORDER"
      "$META_PUBLICATION"
      "$META_FEATURED"
      "$publishable"
    )
    line=${row[${cols[0]}]:-}
    for ((i = 1; i < n_cols; i++)); do
      line+="${sep}${row[${cols[i]}]:-}"
    done
    printf '%s\t%s\t%s\t%s\t\037%s\n' \
      "$pinned" "$sort_order" "$META_YEAR" "$META_SLUG" "$line"
  done | LC_ALL=C sort -t $'\t' -k1,1n -k2,2n -k3,3nr -k4,4 | cut -f5- | sed $'s/^\037//'
}

# One project's sidecar path, or a named error. The storage stays private to
# the module; every accessor crosses this guard.
project_meta() {
  local meta="$META_DIR/$1.sh"
  if [[ ! -f $meta ]]; then
    echo "error: no project metadata for $1" >&2
    return 1
  fi
  printf '%s' "$meta"
}

# Emit one project's named facts as one unit-separated row.
project_show() {
  local slug=$1
  shift
  local meta field first=1
  meta=$(project_meta "$slug") || return 1
  for field in "$@"; do
    project_known_field "$field" || return 1
  done
  (
    # shellcheck source=/dev/null
    source "$meta"
    for field in "$@"; do
      if ((first)); then
        first=0
      else
        printf '\037'
      fi
      project_field_value "$field"
    done
    printf '\n'
  )
}

# A project's links as title<TAB>url records, in file order.
project_links() {
  local meta entry
  meta=$(project_meta "$1") || return 1
  (
    # shellcheck source=/dev/null
    source "$meta"
    if ((${#META_LINKS[@]})); then
      for entry in "${META_LINKS[@]}"; do
        printf '%s\n' "$entry"
      done
    fi
  )
}

# A project's tags, one per line, in file order.
project_tags() {
  local meta tag
  meta=$(project_meta "$1") || return 1
  (
    # shellcheck source=/dev/null
    source "$meta"
    if ((${#META_TAGS[@]})); then
      for tag in "${META_TAGS[@]}"; do
        printf '%s\n' "$tag"
      done
    fi
  )
}
