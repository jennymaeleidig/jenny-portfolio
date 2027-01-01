#!/usr/bin/env bash
# The route table: every route the build emits, with the address it declares.
#
# One record drives both jobs that used to derive addresses separately: the
# renderer walks it to produce output, and the sitemap walks it to publish
# locs. A route is a page, so it carries what renders it as well as where it
# lives — the one exception is a redirect, a route that forwards to a real
# page instead of being one. An article has no page, so the project record's
# publishability rule keeps it out of the table rather than leaving a second
# check in the renderer.
#
# Records are unit-separated, the same as the project and career modules. A
# row carries these named fields, emitted in the order the caller lists them:
#
#   address, output, indexable, kind, layout, argument, source
#
# `indexable=false` excludes a route from the sitemap and means it claims no
# canonical URL of its own: the 404 omits a canonical link, while a redirect
# points its canonical link at the target address. `kind` is `layout` for a
# page rendered through a layout, or `project` for a page jenny rendered and
# the build relocates.

# shellcheck source=/dev/null
source "$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/projects.sh"

route_known_field() {
  case $1 in
    address | output | indexable | kind | layout | argument | source) return 0 ;;
    *)
      echo "error: unknown route field '$1'" >&2
      return 1
      ;;
  esac
}

# One route's named fields, unit-separated.
route_row() {
  local address=$1 output=$2 indexable=$3 kind=$4 layout=$5 argument=$6 source=$7
  shift 7
  local field value first=1
  for field in "$@"; do
    case $field in
      address) value=$address ;;
      output) value=$output ;;
      indexable) value=$indexable ;;
      kind) value=$kind ;;
      layout) value=$layout ;;
      argument) value=$argument ;;
      source) value=$source ;;
    esac
    if ((first)); then
      first=0
    else
      printf '\037'
    fi
    printf '%s' "$value"
  done
  printf '\n'
}

# Where an address's page lands under DIST.
route_output() {
  local address=$1
  if [[ -z $address || $address != /* || $address == *\\* || $address == *//* ]]; then
    echo "error: invalid route address '$address'" >&2
    return 1
  fi
  if [[ $address == / ]]; then
    printf '%s/index.html' "${DIST%/}"
    return 0
  fi

  local trimmed=${address#/}
  trimmed=${trimmed%/}
  if [[ -z $trimmed ]]; then
    echo "error: invalid route address '$address'" >&2
    return 1
  fi

  local rest=$trimmed segment
  while true; do
    if [[ $rest == */* ]]; then
      segment=${rest%%/*}
      rest=${rest#*/}
    else
      segment=$rest
      rest=
    fi
    if [[ -z $segment || $segment == "." || $segment == ".." ]]; then
      echo "error: invalid route address '$address'" >&2
      return 1
    fi
    [[ -n $rest ]] || break
  done

  printf '%s%s/index.html' "${DIST%/}" "${address%/}"
}

# One project page's route. post.sh names its own address while jenny renders
# it, so it asks this function rather than spelling the path a second time.
project_route() {
  local slug=$1
  shift
  local -a fields=("$@")
  local field address output source
  for field in "${fields[@]}"; do
    route_known_field "$field" || return 1
  done
  address="/projects/$slug/"
  output=$(route_output "$address") || return 1
  source="${DIST%/}/post/$slug.html"
  route_row "$address" "$output" true project "" "" "$source" "${fields[@]}"
}

# Emit the routes the build renders through a layout. This is the address
# table a navigation link reads, and it needs no project records.
layout_route_records() {
  local -a fields=("$@")
  local field category section output categories sections
  for field in "${fields[@]}"; do
    route_known_field "$field" || return 1
  done

  output=$(route_output /) || return 1
  route_row / "$output" true layout home "" "" "${fields[@]}"

  # The catalogue sits at /work/projects/, the same shape as /work/career/, and
  # the bare /work/ address forwards to it. The redirect's target is spelled
  # here rather than asked of route_address, which would re-enter this table.
  output=$(route_output /work/projects/) || return 1
  route_row /work/projects/ "$output" true \
    layout work "" "" "${fields[@]}"
  output=$(route_output /work/) || return 1
  route_row /work/ "$output" false \
    layout redirect /work/projects/ "" "${fields[@]}"

  categories=$(vocabulary_words categories) || return 1
  if [[ -n $categories ]]; then
    while IFS= read -r category; do
      [[ -n $category ]] || continue
      output=$(route_output "/work/$category/") || return 1
      route_row "/work/$category/" "$output" true \
        layout work "$category" "" "${fields[@]}"
    done <<< "$categories"
  fi

  output=$(route_output /work/career/) || return 1
  route_row /work/career/ "$output" true layout career "" "" "${fields[@]}"

  sections=$(vocabulary_words career-sections) || return 1
  if [[ -n $sections ]]; then
    while IFS= read -r section; do
      [[ -n $section ]] || continue
      output=$(route_output "/work/career/$section/") || return 1
      route_row "/work/career/$section/" "$output" true \
        layout career "$section" "" "${fields[@]}"
    done <<< "$sections"
  fi

  output=$(route_output /about/) || return 1
  route_row /about/ "$output" true layout about "" "" "${fields[@]}"
  output=$(route_output /now/) || return 1
  route_row /now/ "$output" true layout now "" "" "${fields[@]}"

  # The 404 is a page with no address to claim: it answers unknown paths and
  # asks not to be indexed.
  output=$(route_output /404/) || return 1
  route_row /404/ "$output" false layout 404 "" "" "${fields[@]}"
}

# Emit the route table once: every layout route, then every publishable
# project's page. Callers name the fields they need: the renderer asks for the
# render kind and source, the sitemap for the address and indexability.
route_records() {
  local -a fields=("$@")
  local slug publishable projects

  layout_route_records "${fields[@]}" || return 1

  projects=$(project_records slug publishable) || return 1
  if [[ -n $projects ]]; then
    while IFS=$'\037' read -r slug publishable; do
      [[ $publishable == true ]] || continue
      project_route "$slug" "${fields[@]}" || return 1
    done <<< "$projects"
  fi
}

# The address of a layout route. The navigation bars and filters name the
# layout and its optional argument, the same words the route table reads from
# the vocabulary, and never spell an address.
route_address() {
  local layout=$1 argument=${2:-}
  local address record_layout record_argument records
  records=$(layout_route_records address layout argument) || return 1
  if [[ -n $records ]]; then
    while IFS=$'\037' read -r address record_layout record_argument; do
      if [[ $record_layout == "$layout" && $record_argument == "$argument" ]]; then
        printf '%s' "$address"
        return 0
      fi
    done <<< "$records"
  fi
  local suffix=''
  [[ -n $argument ]] && suffix=" with argument '$argument'"
  echo "error: no route for layout '$layout'$suffix" >&2
  return 1
}

# A project as a row for a page that links to it: the catalogue and the
# featured grid. The route table owns the address, so `href` is resolved here;
# an article has no route, so its href is its publication. Callers name the
# project fields they print, exactly as project_records.
project_row_records() {
  local -a fields=("$@")
  local -a record_fields=()
  local -a record
  local field href value first
  local i

  for field in "${fields[@]}"; do
    case $field in
      href | publishable | publication) ;;
      *)
        project_known_field "$field" || return 1
        record_fields+=("$field")
        ;;
    esac
  done

  while IFS=$'\037' read -r -a record; do
    local slug=${record[0]:-} publishable=${record[1]:-} publication=${record[2]:-}
    if [[ $publishable == true ]]; then
      href=$(project_route "$slug" address) || return 1
    else
      href=$publication
    fi
    first=1
    i=0
    for field in "${fields[@]}"; do
      case $field in
        href) value=$href ;;
        publishable) value=$publishable ;;
        publication) value=$publication ;;
        *)
          # read drops a trailing empty field, so a row's last column can be
          # absent under `set -u`.
          value=${record[3 + i]:-}
          i=$((i + 1))
          ;;
      esac
      if ((first)); then
        first=0
      else
        printf '\037'
      fi
      printf '%s' "$value"
    done
    printf '\n'
  done < <(project_records slug publishable publication "${record_fields[@]}")
}
