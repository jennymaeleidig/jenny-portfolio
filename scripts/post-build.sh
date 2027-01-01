#!/usr/bin/env bash
# Relocate jenny's output into the site's route table and emit the index.
set -euo pipefail

: "${DIST:?DIST is required}"
: "${META_DIR:?META_DIR is required}"
: "${SITE_ROOT:?SITE_ROOT is required}"

shopt -s nullglob
metas=("$META_DIR"/*.sh)

if ((${#metas[@]} == 0)); then
  echo "error: no staged projects to route" >&2
  exit 1
fi

# shellcheck source=/dev/null
source "$SITE_ROOT/scripts/routes.sh"

# Resolve a directory path (which may not exist yet) to its canonical path
# using Bash 3.2 compatible cd -P / pwd -P on the deepest existing ancestor.
resolve_canonical_dir() {
  local dir=$1
  local -a tail=()
  local ancestor=$dir part next resolved

  while [[ ! -d $ancestor ]]; do
    if [[ -L $ancestor ]]; then
      return 1
    fi
    part=$(basename -- "$ancestor")
    next=$(dirname -- "$ancestor")
    if [[ $next == "$ancestor" ]]; then
      return 1
    fi
    tail=("$part" "${tail[@]+"${tail[@]}"}")
    ancestor=$next
  done

  resolved=$(cd -P -- "$ancestor" 2>/dev/null && pwd -P) || return 1

  if ((${#tail[@]} > 0)); then
    for part in "${tail[@]}"; do
      case $part in
        "" | ".") ;;
        "..")
          if [[ $resolved != "/" ]]; then
            resolved=$(dirname -- "$resolved")
          fi
          ;;
        *)
          if [[ $resolved == "/" ]]; then
            resolved="/$part"
          else
            resolved="$resolved/$part"
          fi
          ;;
      esac
    done
  fi

  printf '%s\n' "$resolved"
}

# Verify that an output path's canonical parent directory is equal to or under
# the canonical DIST directory before creating directories or writing files.
assert_output_within_dist() {
  local output=$1 base parent resolved_dist resolved_parent
  base=$(basename -- "$output")
  if [[ -z $output || -z $base || $base == "." || $base == ".." || -L $output ]]; then
    echo "error: refusing to write outside DIST: $output" >&2
    return 1
  fi
  resolved_dist=$(cd -P -- "$DIST" 2>/dev/null && pwd -P) || {
    echo "error: DIST directory does not exist: $DIST" >&2
    return 1
  }
  parent=$(dirname -- "$output")
  resolved_parent=$(resolve_canonical_dir "$parent") || {
    echo "error: refusing to write outside DIST: $output" >&2
    return 1
  }
  if [[ $resolved_parent != "$resolved_dist" && $resolved_parent != "$resolved_dist"/* ]]; then
    echo "error: refusing to write outside DIST: $output" >&2
    return 1
  fi
}

# Render one layout route to the output path the route table chose. The route
# is the page's own address, so the head can declare a canonical URL without
# every layout having to spell it out again. The renderer passes the address
# and its indexability as the layout's first two arguments; a layout's own
# optional argument is the third. An empty page fails the build rather than
# shipping.
render_route() {
  local address=$1 output=$2 layout=$3 argument=${4:-} indexable=$5
  assert_output_within_dist "$output" || exit 1
  mkdir -p "$(dirname "$output")"
  "$SITE_ROOT/layouts/$layout.sh" "$address" "$indexable" "$argument" > "$output"
  if [[ ! -s $output ]]; then
    echo "error: the $address route was not emitted" >&2
    exit 1
  fi
}

# The feed is out of scope; jenny's feed goes first, and its extra route trees
# are discarded after the route table has moved the project pages out of post/.
rm -f "$DIST/feed.xml"

mkdir -p "$DIST/assets"
cp -R "$SITE_ROOT/assets/." "$DIST/assets/"

# Decode stdin as base64. BSD's base64 spells it `-D` and coreutils' spells it
# `--decode`, and the build does not get to pick a new tool to depend on.
decode_base64() {
  if base64 --decode </dev/null >/dev/null 2>&1; then
    base64 --decode
  else
    base64 -D
  fi
}

# Share cards. A link preview cannot use an SVG, but the poster stays text-only
# by carrying its pixels as a PNG data URI, so the build unwraps that same image
# into the tree. The share card is then the poster the site already draws.
poster_data=$(grep -o 'data:image/png;base64,[A-Za-z0-9+/=]*' "$DIST/assets/sky-poster.svg" | head -n 1 || true)
if [[ -z $poster_data ]]; then
  echo "error: sky-poster.svg carries no PNG to use as the share card" >&2
  exit 1
fi
printf '%s' "${poster_data#data:image/png;base64,}" | decode_base64 > "$DIST/assets/sky-poster.png"
if [[ ! -s $DIST/assets/sky-poster.png ]]; then
  echo "error: the share card was not written" >&2
  exit 1
fi

# Development only: the levers module is not emitted at all without the flag,
# so a production tree has nothing to load and nothing pointing at it.
if [[ ${SKY_LEVERS:-} != 1 ]]; then
  rm -f "$DIST/assets/sky-levers.mjs"
fi

# Determine the maximum number of concurrent layout workers. Honors
# POST_BUILD_JOBS when set (validating it is a positive integer) and otherwise
# falls back to nproc, sysctl, getconf, or 4.
resolve_post_build_jobs() {
  local jobs=${POST_BUILD_JOBS:-}
  if [[ -n $jobs ]]; then
    if [[ ! $jobs =~ ^[1-9][0-9]*$ ]]; then
      echo "error: POST_BUILD_JOBS must be a positive integer, got '$jobs'" >&2
      return 1
    fi
    printf '%s\n' "$jobs"
    return 0
  fi

  if command -v nproc >/dev/null 2>&1; then
    jobs=$(nproc 2>/dev/null || true)
  fi
  if [[ ! $jobs =~ ^[1-9][0-9]*$ ]] && command -v sysctl >/dev/null 2>&1; then
    jobs=$(sysctl -n hw.ncpu 2>/dev/null || true)
  fi
  if [[ ! $jobs =~ ^[1-9][0-9]*$ ]] && command -v getconf >/dev/null 2>&1; then
    jobs=$(getconf _NPROCESSORS_ONLN 2>/dev/null || true)
  fi
  if [[ ! $jobs =~ ^[1-9][0-9]*$ ]]; then
    jobs=4
  fi
  printf '%s\n' "$jobs"
}

max_jobs=$(resolve_post_build_jobs) || exit 1

worker_log_dir=$(mktemp -d "${TMPDIR:-/tmp}/post-build-logs.XXXXXX")
active_pids=()
all_logs=()
layout_failed=0

cleanup_worker_logs() {
  local i
  for ((i = 0; i < ${#active_pids[@]}; i++)); do
    wait "${active_pids[i]}" 2>/dev/null || true
  done
  rm -rf "$worker_log_dir"
}
trap cleanup_worker_logs EXIT

wait_oldest_layout_worker() {
  local pid=${active_pids[0]}
  local -a remaining=()
  local i
  for ((i = 1; i < ${#active_pids[@]}; i++)); do
    remaining+=("${active_pids[i]}")
  done
  active_pids=()
  for ((i = 0; i < ${#remaining[@]}; i++)); do
    active_pids+=("${remaining[i]}")
  done
  if ! wait "$pid"; then
    layout_failed=1
  fi
}

drain_layout_workers() {
  local i
  for ((i = 0; i < ${#active_pids[@]}; i++)); do
    if ! wait "${active_pids[i]}"; then
      layout_failed=1
    fi
  done
  active_pids=()
}

replay_layout_logs() {
  local i log_file
  for ((i = 0; i < ${#all_logs[@]}; i++)); do
    log_file=${all_logs[i]}
    if [[ -s $log_file ]]; then
      cat "$log_file" >&2
    fi
  done
}

# One route table drives both jobs: a layout route is rendered here, and a
# project route is the page jenny already rendered, moved to the address the
# record names. An article has no page, so it has no route to move.
routes=$(route_records kind address output indexable layout argument source) || exit 1
route_index=0
while IFS=$'\037' read -r kind address output indexable layout argument source; do
  [[ -n $kind ]] || continue
  case $kind in
    layout)
      if ! assert_output_within_dist "$output"; then
        drain_layout_workers
        replay_layout_logs
        exit 1
      fi
      mkdir -p "$(dirname -- "$output")"
      log_file="$worker_log_dir/$route_index.err"
      route_index=$((route_index + 1))
      (
        render_route "$address" "$output" "$layout" "$argument" "$indexable"
      ) 2> "$log_file" &
      active_pids+=("$!")
      all_logs+=("$log_file")
      if ((${#active_pids[@]} >= max_jobs)); then
        wait_oldest_layout_worker
      fi
      ;;
    project)
      if [[ ! -s $source ]]; then
        drain_layout_workers
        replay_layout_logs
        echo "error: jenny did not emit a page for $address" >&2
        exit 1
      fi
      if ! assert_output_within_dist "$output"; then
        drain_layout_workers
        replay_layout_logs
        exit 1
      fi
      mkdir -p "$(dirname -- "$output")"
      mv "$source" "$output"
      ;;
  esac
done <<< "$routes"

drain_layout_workers
replay_layout_logs
if ((layout_failed)); then
  exit 1
fi

# Discard the route trees the route table did not claim.
rm -rf "$DIST/post" "$DIST/page" "$DIST/tag"

# /404 is a route like any other, and GitHub Pages also serves a root 404.html
# for unknown paths, so the same page is emitted at both.
cp "$DIST/404/index.html" "$DIST/404.html"

# The sitemap reads the same route table the renderer just walked, so a page
# cannot be published at an address the table does not know.
"$SITE_ROOT/scripts/sitemap.sh"
