#!/usr/bin/env bash

# Load configuration on current dir
function source_blogrc() {
  BLOGRC="$(pwd)/.blogrc"
  if [ -f "$BLOGRC" ]; then
    source $(pwd)/.blogrc
    return 0
  else
    return 1;
  fi
}

# Check if darwin
function is_utils_installed() {
  if [ -z "$SUPPRESS_UTILS_WARN" ] && \
    [[ "$(uname -a)" == *"Darwin"*  && ( -z "$(which gsed)" || -z "$(which gawk)" || -z "$(which ggrep)" || -z "$(which gdate)" ) ]]; then
    return 0
  else
    return 1
  fi
}

ceiling_divide() {
  ceiling_result=$((($1+$2-1)/$2))
}

clean() {
  rm -f $_DIST/index.html
  rm -rf $_DIST/page/
  rm -rf $_DIST/tag/
  rm -rf /tmp/jenny*
}

function join_by { local IFS="$1"; shift; echo "$*"; }

function script_dir() {
  if [[ "$(uname -a)" == *"Darwin"* ]]; then
    echo $(dirname "$(readlink $(which $BASH_SOURCE))")
  else
    echo $(dirname -- "$(readlink -e -- $BASH_SOURCE)")
  fi
}

function is_installed() {
  # Use project dir when symlinked
  if [[ script_dir = "." ]]; then
    return 0 # Installed
  else
    return 1 # Not installed
  fi
}

LOCK_SLUGS=()
LOCK_FN_SUMS=()
LOCK_CONTENT_SUMS=()

function load_blog_lock() {
  LOCK_SLUGS=()
  LOCK_FN_SUMS=()
  LOCK_CONTENT_SUMS=()
  local slug fn_sum content_sum
  if [[ -f $BLOG_LOCK ]]; then
    while read -r slug fn_sum content_sum || [[ -n $slug ]]; do
      [[ -n $slug ]] || continue
      LOCK_SLUGS+=("$slug")
      LOCK_FN_SUMS+=("$fn_sum")
      LOCK_CONTENT_SUMS+=("$content_sum")
    done < "$BLOG_LOCK"
  fi
}

function _lock_has_slug() {
  local target=$1
  local i
  for (( i=0; i<${#LOCK_SLUGS[@]}; i++ )); do
    if [[ ${LOCK_SLUGS[i]} == "$target" ]]; then
      return 0
    fi
  done
  return 1
}

function lock_add() {
  local slug=$1
  local fn_sum=$2
  local content_sum=$3
  printf '%s %s %s\n' "$slug" "$fn_sum" "$content_sum" >> "$BLOG_LOCK"
  LOCK_SLUGS+=("$slug")
  LOCK_FN_SUMS+=("$fn_sum")
  LOCK_CONTENT_SUMS+=("$content_sum")
}

function lock_update() {
  local slug=$1
  local fn_sum=$2
  local content_sum=$3
  local new_slugs=()
  local new_fn_sums=()
  local new_content_sums=()
  local i
  for (( i=0; i<${#LOCK_FN_SUMS[@]}; i++ )); do
    if [[ ${LOCK_FN_SUMS[i]} != "$fn_sum" ]]; then
      new_slugs+=("${LOCK_SLUGS[i]}")
      new_fn_sums+=("${LOCK_FN_SUMS[i]}")
      new_content_sums+=("${LOCK_CONTENT_SUMS[i]}")
    fi
  done
  new_slugs+=("$slug")
  new_fn_sums+=("$fn_sum")
  new_content_sums+=("$content_sum")

  LOCK_SLUGS=("${new_slugs[@]}")
  LOCK_FN_SUMS=("${new_fn_sums[@]}")
  LOCK_CONTENT_SUMS=("${new_content_sums[@]}")

  {
    for (( i=0; i<${#LOCK_SLUGS[@]}; i++ )); do
      printf '%s %s %s\n' "${LOCK_SLUGS[i]}" "${LOCK_FN_SUMS[i]}" "${LOCK_CONTENT_SUMS[i]}"
    done
  } > "$BLOG_LOCK"
}

function get_total_post_count() {
  local count=0
  local f1
  for f1 in "$@"; do
    if ! is_draft "$f1" && ! is_scheduled "$f1"; then
      (( count++ ))
    fi
  done
  printf '%s\n' "$count"
}

function get_total_page_count() {
  # usage fn(total post count, posts per page)
  echo $((($1+$2-1)/$2))
}

function get_full_filename() {
  local path=$1
  while [[ $path == */ && $path != "/" ]]; do
    path=${path%/}
  done
  printf '%s\n' "${path##*/}"
}

function get_extension() {
  local name=${1##*/}
  printf '%s\n' "${name##*.}"
}

function get_filename() {
  local name=${1##*/}
  printf '%s\n' "${name%%.*}"
}

function get_unique_slug() {
  local name=${1##*/}
  name=${name%%.*}
  local slug
  local re='^([0-9]{4})-([0-9]{2})-([0-9]{2}) (.*)$'
  if [[ $name =~ $re ]]; then
    slug=${BASH_REMATCH[4]}
  else
    slug="${name}.md"
  fi
  slug=${slug// /-}

  if _lock_has_slug "$slug"; then
    # slug exists
    local i=2
    while _lock_has_slug "$slug-$i"; do
      (( i++ ))
    done
    printf '%s\n' "$slug-$i"
  else
    printf '%s\n' "$slug"
  fi
}

function get_existing_slug() {
  local filename_sum=$1
  local i
  for (( i=0; i<${#LOCK_FN_SUMS[@]}; i++ )); do
    if [[ ${LOCK_FN_SUMS[i]} == "$filename_sum" ]]; then
      printf '%s\n' "${LOCK_SLUGS[i]}"
      return 0
    fi
  done
}

function get_id() {
  echo $(get_full_filename "$1") | rev | cut -d ' ' -f 2 | rev
}

function get_timestamp() {
  local name=${1##*/}
  name=${name%%.*}
  printf '%s\n' "${name%% *}"
}

function get_post_date() {
  local name=${1##*/}
  name=${name%%.*}
  local ts=${name%% *}
  local re='^([0-9]{4})-([0-9]{2})-([0-9]{2})(.*)$'
  if [[ $ts =~ $re ]]; then
    printf '%s/%s%s\n' "${BASH_REMATCH[2]}" "${BASH_REMATCH[3]}" "${BASH_REMATCH[4]}"
  else
    printf '%s\n' "$ts"
  fi
}

function get_post_date_full() {
  local name=${1##*/}
  name=${name%%.*}
  local ts=${name%% *}
  local re='^([0-9]{4})-([0-9]{2})-([0-9]{2})(.*)$'
  if [[ $ts =~ $re ]]; then
    printf '%s %s-%s%s\n' "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}" "${BASH_REMATCH[3]}" "${BASH_REMATCH[4]}"
  else
    printf '%s\n' "$ts"
  fi
}

function get_post_date_int() {
  local name=${1##*/}
  name=${name%%.*}
  local ts=${name%% *}
  local re='^([0-9]{4})-([0-9]{2})-([0-9]{2})(.*)$'
  if [[ $ts =~ $re ]]; then
    printf '%s%s%s%s\n' "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}" "${BASH_REMATCH[3]}" "${BASH_REMATCH[4]}"
  else
    printf '%s\n' "$ts"
  fi
}

function get_post_date_rfc822() {
  local name=${1##*/}
  name=${name%%.*}
  local ts=${name%% *}
  local re='^([0-9]{4})-([0-9]{2})-([0-9]{2})(.*)$'
  local formatted=$ts
  if [[ $ts =~ $re ]]; then
    formatted="${BASH_REMATCH[1]}/${BASH_REMATCH[2]}/${BASH_REMATCH[3]}${BASH_REMATCH[4]}"
  fi
  ${DATE:-date} --rfc-822 --date="$formatted"
}

function get_tags() {
  local line
  while IFS= read -r line || [[ -n $line ]]; do
    if [[ $line == "Tags: "* || $line == "tags: "* ]]; then
      printf '%s\n' "${line#*: }"
      return 0
    fi
  done < "$1"
}

function is_draft() {
  # if filename doesn't match publish pattern
  local name=${1##*/}
  name=${name%%.*}
  if ! [[ $name =~ $PUBLISH_PATTERN ]]; then
    return 0 # is draft
  else
    return 1
  fi
}

function is_scheduled() {
  # if the date is in the future, then it's scheduled
  local name=${1##*/}
  name=${name%%.*}
  local ts=${name%% *}
  local re='^([0-9]{4})-([0-9]{2})-([0-9]{2})(.*)$'
  local post_int=$ts
  if [[ $ts =~ $re ]]; then
    post_int="${BASH_REMATCH[1]}${BASH_REMATCH[2]}${BASH_REMATCH[3]}${BASH_REMATCH[4]}"
  fi
  local today=${TODAY:-$(${DATE:-date} +"%Y%m%d")}
  if (( 10#$post_int > 10#$today )); then
    return 0 # is scheduled
  else
    return 1
  fi
}

function get_last_modified_timestamp() {
	date -r "$1" +%s
}

function is_new() {
  local filename_sum=$1
  local i
  for (( i=0; i<${#LOCK_FN_SUMS[@]}; i++ )); do
    if [[ ${LOCK_FN_SUMS[i]} == "$filename_sum" ]]; then
      return 1 # not new
    fi
  done
  return 0 # is new
}

function is_changed() {
  local target=$1
  local i
  for (( i=0; i<${#LOCK_FN_SUMS[@]}; i++ )); do
    if [[ "${LOCK_FN_SUMS[i]} ${LOCK_CONTENT_SUMS[i]}" == "$target" ]]; then
      return 1 # unchanged
    fi
  done
  return 0 # changed
}

function get_title() {
  local line rest out="" ch i len unescaped
  local re='^#[[:space:]](.*)$'
  while IFS= read -r line || [[ -n $line ]]; do
    if [[ $line =~ $re ]]; then
      if [[ $line == "# "* ]]; then
        rest=${line#\# }
      else
        rest=$line
      fi
      if [[ $rest == *\\* ]]; then
        unescaped=""
        len=${#rest}
        i=0
        while (( i < len )); do
          ch=${rest:i:1}
          if [[ $ch == "\\" ]] && (( i + 1 < len )); then
            unescaped+=${rest:i+1:1}
            (( i += 2 ))
          else
            unescaped+=$ch
            (( i += 1 ))
          fi
        done
        rest=$unescaped
      fi
      if [[ -n $out ]]; then
        out+=" $rest"
      else
        out=$rest
      fi
    fi
  done < "$1"
  printf '%s\n' "$out"
}

function get_page_old_url() {
  local page=$1
  if [[ $(( page - 1 )) > 0 ]]; then
    echo "$ROOT/page/$(( $page - 1 )).html"
  else
    echo ""
  fi
}

function get_page_new_url() {
  local page=$1
  local total_page_count=$2
  if [[ $(( page + 1 )) == $total_page_count ]]; then
    echo "../"
  else
    echo "$ROOT/page/$(( page + 1 )).html"
  fi
}

