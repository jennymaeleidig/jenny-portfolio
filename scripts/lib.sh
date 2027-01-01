#!/usr/bin/env bash
# Shared helpers for the build and its layouts.

# shellcheck source=/dev/null
source "$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/frontmatter.sh"

# Vocabulary lives in files, not in this script: one file per domain under
# vocabulary/, holding "word=Label" lines in canonical order. A word is
# declared once, so its membership, its label and its place cannot drift
# apart, and adding one is a content change.
vocabulary_dir=${VOCABULARY_DIR:-$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)/vocabulary}

# Every vocabulary function takes the domain first, then the word: the domain
# names the file, and the word is what a page or a frontmatter field carries.

# The entries of a domain, comments and blank lines dropped.
# Every entry must be word=Label with word matching ^[a-z0-9-]+$.
vocabulary_entries() {
  local file="$vocabulary_dir/$1"
  VOCAB_FILE=$file LC_ALL=C awk '
    {
      sub(/#.*/, "")
      sub(/[[:space:]]*$/, "")
      if ($0 == "") next
      eq = index($0, "=")
      word = (eq > 0 ? substr($0, 1, eq - 1) : $0)
      if (eq == 0 || word !~ /^[a-z0-9-]+$/) {
        printf "error: %s: invalid vocabulary word '\''%s'\'' (must match ^[a-z0-9-]+$)\n", ENVIRON["VOCAB_FILE"], word > "/dev/stderr"
        failed = 1
        exit 1
      }
      lines[++n] = $0
    }
    END {
      if (failed) exit 1
      for (i = 1; i <= n; i++) print lines[i]
    }
  ' "$file"
}

# The words of a domain, in canonical order. Every word must be a safe slug
# so routes and filenames derived from vocabulary entries cannot traverse
# directories or inject control characters.
vocabulary_words() {
  local entries
  entries=$(vocabulary_entries "$1") || return 1
  [[ -n $entries ]] || return 0
  printf '%s\n' "$entries" | cut -d= -f1
}

# Load and validate a domain's vocabulary words into a Bash 3.2 variable cache,
# keyed by sanitized domain name and invalidated if vocabulary_dir changes.
_vocabulary_load_words() {
  local domain=$1 file="$vocabulary_dir/$1"
  local key=${domain//[^A-Za-z0-9_]/_}
  local dir_var="_vocab_words_dir_${key}"
  local words_var="_vocab_words_${key}"

  if [[ ${!dir_var:-} == "$vocabulary_dir" && -n ${!words_var:-} ]]; then
    return 0
  fi

  if [[ ! -r $file ]]; then
    printf 'error: %s: cannot read vocabulary file\n' "$file" >&2
    return 1
  fi

  # shellcheck disable=SC2034 # LC_ALL scopes regex and [[:space:]] to ASCII C locale
  local LC_ALL=C line word words=$'\n'
  while IFS= read -r line || [[ -n $line ]]; do
    line=${line%%#*}
    while [[ $line == *[[:space:]] ]]; do
      line=${line%?}
    done
    [[ -n $line ]] || continue
    if [[ $line != *=* ]]; then
      printf "error: %s: invalid vocabulary word '%s' (must match ^[a-z0-9-]+$)\n" "$file" "$line" >&2
      return 1
    fi
    word=${line%%=*}
    if [[ ! $word =~ ^[a-z0-9-]+$ ]]; then
      printf "error: %s: invalid vocabulary word '%s' (must match ^[a-z0-9-]+$)\n" "$file" "$word" >&2
      return 1
    fi
    words+="$word"$'\n'
  done < "$file"

  printf -v "$words_var" '%s' "$words"
  printf -v "$dir_var" '%s' "$vocabulary_dir"
}

# Whether a word belongs to a domain.
vocabulary_has() {
  local domain=$1 word=$2
  _vocabulary_load_words "$domain" || return 1
  local key=${domain//[^A-Za-z0-9_]/_}
  local words_var="_vocab_words_${key}"
  local cached=${!words_var}
  [[ -n $word && $word != *$'\n'* && $cached == *$'\n'"$word"$'\n'* ]]
}

# The label for a word in a domain; empty when the word is not there.
vocabulary_label() {
  local entries
  entries=$(vocabulary_entries "$1") || return 1
  [[ -n $entries ]] || return 0
  printf '%s\n' "$entries" | awk -F= -v word="$2" '$1 == word { sub(/^[^=]*=/, ""); print; exit }'
}

# Quote one value for a sourceable sidecar. printf's %q leaves a leading
# tilde bare in bash 3.2, so a title beginning with ~ would expand when the
# sidecar is sourced; single quotes stop every expansion. A quote inside is
# written as the usual close/escape/reopen sequence.
shell_quote() {
  local q="'" rep="'\\''"
  printf "'%s'" "${1//$q/$rep}"
}

html_escape() {
  printf '%s' "$1" | sed \
    -e 's/&/\&amp;/g' \
    -e 's/</\&lt;/g' \
    -e 's/>/\&gt;/g' \
    -e 's/"/\&quot;/g'
}

# The attribute marking the current page in a link bar, or nothing when the
# link is not the current one.
current_page_attr() {
  if [[ $1 == "$2" ]]; then
    printf ' aria-current="page"'
  fi
}

# Whether a string is an http(s) URL, the only thing a link may point at.
is_http_url() {
  [[ $1 =~ ^https?://[^[:space:]]+$ ]]
}

# Match the ASCII control-character rule enforced by frontmatter.sh
# ([\001-\037\177], which includes \t, \n, \r, and the \037 record separator).
has_control_chars() {
  # shellcheck disable=SC2034 # LC_ALL scopes [[:cntrl:]] to ASCII [\001-\037\177]
  local LC_ALL=C
  [[ $1 == *[[:cntrl:]]* ]]
}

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

# Verify that a site-relative asset path stays under /assets/ with no control
# characters or '..' segments, and (when site_root is given) resolves
# canonically to a regular file inside $site_root/assets/.
validate_site_asset_path() {
  local site_root=$1 asset_path=$2 resolved_assets resolved_target
  if [[ -z $asset_path ]] || has_control_chars "$asset_path"; then
    return 1
  fi
  if [[ $asset_path != /assets/* || $asset_path == */ ]]; then
    return 1
  fi
  if [[ $asset_path == */.. || $asset_path == */../* ]]; then
    return 1
  fi
  if [[ -z $site_root ]]; then
    return 0
  fi
  resolved_assets=$(cd -P -- "$site_root/assets" 2>/dev/null && pwd -P) || return 1
  resolved_target=$(resolve_path "$site_root$asset_path") || return 1
  if [[ ! -f $resolved_target || $resolved_target != "$resolved_assets/"* ]]; then
    return 1
  fi
}

# The parser and the GFM extensions the site pins, in one place. jenny reads
# the command as a string, so the build exports it from this array; the
# layouts and the staging step call render_markdown and never spell it.
MARKDOWN=(cmark-gfm --extension table --extension autolink)
# shellcheck disable=SC2034 # exported by scripts/build.sh
MARKDOWN_COMMAND="${MARKDOWN[*]}"

# Render markdown from stdin.
render_markdown() {
  "${MARKDOWN[@]}"
}

# Render a hand-written markdown page, dropping its frontmatter.
markdown_body() {
  frontmatter_body "$1" | render_markdown
}

# Rendered prose as a plain string: markup stripped, whitespace folded, and the
# entities cmark writes put back. A meta tag needs raw text it escapes once, so
# undoing the parser's escaping here is what keeps `&` from becoming `&amp;amp;`.
prose_text() {
  awk '
    { text = text " " $0 }
    END {
      gsub(/<[^>]*>/, "", text)
      # The parser escapes these four; undo them before the amp entity, so an
      # escaped `&lt;` in the source comes back as the text it was written to be.
      gsub(/&lt;/, "<", text)
      gsub(/&gt;/, ">", text)
      gsub(/&quot;/, "\"", text)
      gsub(/&amp;/, "\\&", text)
      gsub(/[[:space:]]+/, " ", text)
      sub(/^ /, "", text)
      sub(/ $/, "", text)
      print text
    }
  '
}

# The opening paragraph of a markdown body: the text after an optional H1,
# up to the next blank line. The rule lives on the source, so a project's
# blurb and About's description cannot extract it differently.
opening_paragraph() {
  awk '
    !started && /^#[[:space:]]/ { started = 1; next }
    !started && /^[[:space:]]*$/ { next }
    !started { started = 1 }
    started && /^[[:space:]]*$/ { if (text != "") exit; next }
    started { text = (text == "" ? $0 : text " " $0) }
    END { print text }
  '
}

# The opening paragraph of a markdown file, dropping its frontmatter.
lead_paragraph() {
  frontmatter_body "$1" | opening_paragraph
}
