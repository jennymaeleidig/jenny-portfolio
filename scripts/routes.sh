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

if [[ -n ${_ROUTES_SH_LOADED:-} ]]; then
  return 0
fi
_ROUTES_SH_LOADED=1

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

# One route's named fields, unit-separated. When `output` is omitted (empty),
# compute it lazily via parameter expansion only if the caller asks for it.
route_row() {
  local address=$1 output=$2 indexable=$3 kind=$4 layout=$5 argument=$6 source=$7
  shift 7
  local field value first=1
  local _ROUTE_OUTPUT=''
  if [[ -z $output ]]; then
    for field in "$@"; do
      if [[ $field == output ]]; then
        _resolve_route_output "$address" || return 1
        output=$_ROUTE_OUTPUT
        break
      fi
    done
  fi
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

# Validate an address and compute its output path under DIST into _ROUTE_OUTPUT
# without spawning a subshell.
_resolve_route_output() {
  local address=$1
  _ROUTE_OUTPUT=''
  if [[ -z $address || $address != /* || $address == *\\* || $address == *//* ]]; then
    echo "error: invalid route address '$address'" >&2
    return 1
  fi
  if [[ $address == / ]]; then
    _ROUTE_OUTPUT="${DIST%/}/index.html"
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

  _ROUTE_OUTPUT="${DIST%/}${address%/}/index.html"
}

# Where an address's page lands under DIST.
route_output() {
  local _ROUTE_OUTPUT=''
  _resolve_route_output "$1" || return 1
  printf '%s' "$_ROUTE_OUTPUT"
}

# The route address of a project page, owned here so project_route and
# project_row_records share one spelling without spawning a subshell.
_project_address_into() {
  _PROJECT_ADDRESS="/projects/$1/"
}

# One project page's route. post.sh names its own address while jenny renders
# it, so it asks this function rather than spelling the path a second time.
project_route() {
  local slug=$1
  shift
  local -a fields=("$@")
  local i count=${#fields[@]} address source='' need_source=0
  local _PROJECT_ADDRESS=''
  for ((i = 0; i < count; i++)); do
    route_known_field "${fields[i]}" || return 1
    if [[ ${fields[i]} == source ]]; then
      need_source=1
    fi
  done
  _project_address_into "$slug"
  address=$_PROJECT_ADDRESS
  if ((need_source)); then
    source="${DIST%/}/post/$slug.html"
  fi
  route_row "$address" "" true project "" "" "$source" "${fields[@]+"${fields[@]}"}"
}

# Cached layout route table in parallel Bash 3.2 indexed arrays. Preserved
# across repeated sources of this file when `vocabulary_dir` has not changed.
_layout_route_cache_loaded=${_layout_route_cache_loaded:-0}
_layout_route_cache_vocab_dir=${_layout_route_cache_vocab_dir:-}

_layout_routes_append() {
  _layout_route_addresses+=("$1")
  _layout_route_indexables+=("$2")
  _layout_route_layouts+=("$3")
  _layout_route_arguments+=("$4")
}

# shellcheck disable=SC2154 # _vocab_words and vocabulary_dir are defined in scripts/lib.sh
_layout_routes_load() {
  local i count category section
  _layout_route_addresses=()
  _layout_route_indexables=()
  _layout_route_layouts=()
  _layout_route_arguments=()
  _layout_route_cache_loaded=0
  _layout_route_cache_vocab_dir=""

  _layout_routes_append / true home ""

  # The catalogue sits at /work/projects/, the same shape as /work/career/, and
  # the bare /work/ address forwards to it. The redirect's target is spelled
  # here rather than asked of route_address, which would re-enter this table.
  _layout_routes_append /work/projects/ true work ""
  _layout_routes_append /work/ false redirect /work/projects/

  if ! _vocabulary_read categories; then
    _layout_route_addresses=()
    _layout_route_indexables=()
    _layout_route_layouts=()
    _layout_route_arguments=()
    return 1
  fi
  count=${#_vocab_words[@]}
  for ((i = 0; i < count; i++)); do
    category=${_vocab_words[i]}
    _layout_routes_append "/work/$category/" true work "$category"
  done

  _layout_routes_append /work/career/ true career ""

  if ! _vocabulary_read career-sections; then
    _layout_route_addresses=()
    _layout_route_indexables=()
    _layout_route_layouts=()
    _layout_route_arguments=()
    return 1
  fi
  count=${#_vocab_words[@]}
  for ((i = 0; i < count; i++)); do
    section=${_vocab_words[i]}
    _layout_routes_append "/work/career/$section/" true career "$section"
  done

  _layout_routes_append /about/ true about ""
  _layout_routes_append /now/ true now ""

  # The 404 is a page with no address to claim: it answers unknown paths and
  # asks not to be indexed.
  _layout_routes_append /404/ false 404 ""

  _layout_route_cache_vocab_dir=$vocabulary_dir
  _layout_route_cache_loaded=1
}

# shellcheck disable=SC2154 # vocabulary_dir is defined in scripts/lib.sh
_layout_routes_ensure() {
  if ((_layout_route_cache_loaded)) && [[ $_layout_route_cache_vocab_dir == "$vocabulary_dir" ]]; then
    return 0
  fi
  _layout_routes_load
}

# Emit the routes the build renders through a layout. This is the address
# table a navigation link reads, and it needs no project records.
layout_route_records() {
  local -a fields=("$@")
  local i count=${#fields[@]}
  for ((i = 0; i < count; i++)); do
    route_known_field "${fields[i]}" || return 1
  done

  _layout_routes_ensure || return 1

  count=${#_layout_route_addresses[@]}
  for ((i = 0; i < count; i++)); do
    route_row \
      "${_layout_route_addresses[i]}" \
      "" \
      "${_layout_route_indexables[i]}" \
      layout \
      "${_layout_route_layouts[i]}" \
      "${_layout_route_arguments[i]}" \
      "" \
      "${fields[@]+"${fields[@]}"}" || return 1
  done
}

# Emit the route table once: every layout route, then every publishable
# project's page. Callers name the fields they need: the renderer asks for the
# render kind and source, the sitemap for the address and indexability.
route_records() {
  local -a fields=("$@")
  local slug publishable projects

  layout_route_records "${fields[@]+"${fields[@]}"}" || return 1

  projects=$(project_records slug publishable) || return 1
  if [[ -n $projects ]]; then
    while IFS=$'\037' read -r slug publishable; do
      [[ $publishable == true ]] || continue
      project_route "$slug" "${fields[@]+"${fields[@]}"}" || return 1
    done <<< "$projects"
  fi
}

# The address of a layout route. The navigation bars and filters name the
# layout and its optional argument, the same words the route table reads from
# the vocabulary, and never spell an address.
route_address() {
  local layout=${1:-} argument=${2:-}
  _layout_routes_ensure || return 1
  local i count=${#_layout_route_addresses[@]}
  for ((i = 0; i < count; i++)); do
    if [[ ${_layout_route_layouts[i]} == "$layout" && ${_layout_route_arguments[i]} == "$argument" ]]; then
      printf '%s' "${_layout_route_addresses[i]}"
      return 0
    fi
  done
  local suffix=''
  [[ -n $argument ]] && suffix=" with argument '$argument'"
  echo "error: no route for layout '$layout'$suffix" >&2
  return 1
}

# A project as a row for a page that links to it: the catalogue and the
# featured grid. The route table owns the address, so `href` is resolved here;
# an article has no route, so its href is its publication. Callers name the
# project fields they print, exactly as project_records, and may pass a leading
# `--category <name>` filter to skip non-matching rows before resolving href.
project_row_records() {
  local filter_category=''
  if [[ ${1:-} == --category ]]; then
    if (($# < 2)); then
      echo "error: --category requires a value" >&2
      return 1
    fi
    filter_category=$2
    shift 2
  fi

  local -a fields=("$@")
  local -a record_fields=()
  local -a record
  local field href value line sep=$'\037' first
  local _PROJECT_ADDRESS=''
  local i

  for field in "${fields[@]}"; do
    case $field in
      href | publishable | publication | category) ;;
      *)
        project_known_field "$field" || return 1
        record_fields+=("$field")
        ;;
    esac
  done

  while IFS=$'\037' read -r -a record; do
    local slug=${record[0]:-} publishable=${record[1]:-}
    local publication=${record[2]:-} row_category=${record[3]:-}
    if [[ -n $filter_category && $row_category != "$filter_category" ]]; then
      continue
    fi
    if [[ $publishable == true ]]; then
      _project_address_into "$slug"
      href=$_PROJECT_ADDRESS
    else
      href=$publication
    fi
    first=1
    line=''
    i=0
    for field in "${fields[@]}"; do
      case $field in
        href) value=$href ;;
        publishable) value=$publishable ;;
        publication) value=$publication ;;
        category) value=$row_category ;;
        *)
          # read drops a trailing empty field, so a row's last column can be
          # absent under `set -u`.
          value=${record[4 + i]:-}
          i=$((i + 1))
          ;;
      esac
      if ((first)); then
        first=0
        line=$value
      else
        line+="${sep}${value}"
      fi
    done
    printf '%s\n' "$line"
  done < <(project_records slug publishable publication category ${record_fields[@]+"${record_fields[@]}"})
}

# Preload the layout route cache in the parent shell when this module is
# sourced so command substitutions like $(route_address home) inherit the
# populated indexed arrays without re-reading vocabulary files.
_layout_routes_ensure || return 1
