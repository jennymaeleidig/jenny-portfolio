#!/usr/bin/env bash

# Creates individual post pages
render () {
  local file=$1
  local destination=$2
  local title=$3
  local slug=$4
  local tags=$5
  local post_date=$6
  local post_date_rfc822=$7

  if [[ -z $post_date ]]; then
    post_date=$(get_post_date "$file")
  fi
  if [[ -z $post_date_rfc822 ]]; then
    post_date_rfc822=$(get_post_date_rfc822 "$file")
  fi

  # Copy source file to temp file while stripping tags: lines
  local line
  {
    while IFS= read -r line || [[ -n $line ]]; do
      [[ $line == "tags: "* ]] && continue
      printf '%s\n' "$line"
    done < "$file"
  } > "$SOURCE_TEMP_FILE"

  # Run markdown interpreter
  eval "$MARKDOWN_COMMAND $SOURCE_TEMP_FILE > $RENDER_TEMP_FILE"

  # Read rendered HTML while deleting <h1.*>.*</h1>
  local post_contents=""
  local has_content=0
  local prefix suffix
  while IFS= read -r line || [[ -n $line ]]; do
    if [[ $line == *"<h1"*">"*"</h1>"* ]]; then
      prefix=${line%%"<h1"*}
      suffix=${line##*"</h1>"}
      line="${prefix}${suffix}"
    fi
    if (( has_content )); then
      post_contents+=$'\n'"$line"
    else
      post_contents=$line
      has_content=1
    fi
  done < "$RENDER_TEMP_FILE"
  while [[ $post_contents == *$'\n' ]]; do
    post_contents=${post_contents%$'\n'}
  done

  # Push variables to template file
  POST_TITLE=$title \
    POST_URL="/post/$slug.html" \
    POST_DATE=$post_date \
    POST_DATE_RFC822=$post_date_rfc822 \
    POST_CONTENTS=$post_contents \
    BLOG_HOST=$BLOG_HOST \
    BLOG_TITLE=$BLOG_TITLE \
    TAGS=$tags \
    $LAYOUT_DIR/post.sh > $destination
}

# Inserts each article into an index or pagination page
index_insert () {
  local file=$1
  local slug=$2
  local title=$3
  local total_post_count=$4
  local total_page_count=$5
  local post_index=$6
  local page=$7
  local post_date=$8
  local post_date_rfc822=$9

  if [[ -z $post_date ]]; then
    post_date=$(get_post_date "$file")
  fi
  if [[ -z $post_date_rfc822 ]]; then
    post_date_rfc822=$(get_post_date_rfc822 "$file")
  fi
  local is_page_new=$(( $post_index % $POSTS_PER_PAGE ))
  local url_prefix=""
  local root="./.."

  # If working on a tag index page, adjust pagination links
  if [ $_TAGNAME ]; then
    url_prefix="./.."
    root="."
  fi

  local dq='"'
  local esc_dq='\"'
  local escaped_title=${title//$dq/$esc_dq}

  # Create the export line for the index.sh template
  IndexList+=("POST_URL=\"$url_prefix/post/$slug.html\" POST_TITLE=\"$escaped_title\" POST_DATE=\"$post_date\" POST_DATE_RFC822=\"$post_date_rfc822\" TAGNAME=\"$_TAGNAME\"")

  # Create page when we have enough for a page
  # Or when we don't have any more
  if (( $is_page_new == 0 )) || (( $post_index == $total_post_count )); then

    # Add the older page nav
    PAGE_OLD=$(ROOT=$root get_page_old_url $page )
    PAGE_NEW=$(ROOT=$root get_page_new_url $page $total_page_count)

    # This is where we should generate the heredocs template for index
    if (( $page == $total_page_count )); then
      # This is the generation for the main index, i.e. /
      IndexList=$(join_by '✂︎' "${IndexList[@]}")
      if (( ${#IndexList[@]} < $POSTS_PER_PAGE )) && (( $total_page_count > 1 )); then
        # If main index page is not full, fill from next page
        IFS='✂︎' read -r -a append <<< "$LastList"
        IndexList="BREAK=$(($total_page_count - 1))✂︎$IndexList"
        for (( idx=$POSTS_PER_PAGE ; idx>${#IndexList[@]} ; idx-- )) ; do
          IndexList="${append[idx]}✂︎$IndexList"
        done
      fi
      LIST="$IndexList" \
	URL_PREFIX="." \
        PAGE_OLD=$PAGE_OLD \
        TAGNAME=$_TAGNAME \
        BLOG_HOST=$BLOG_HOST \
        BLOG_TITLE=$BLOG_TITLE \
        $LAYOUT_DIR/index.sh > "$_DIST/index.html"

      echo "$T ⌁ Generating RSS feed"

      LIST="$IndexList" \
        PAGE_OLD=$PAGE_OLD \
        TAGNAME=$_TAGNAME \
        BLOG_HOST=$BLOG_HOST \
        BLOG_TITLE=$BLOG_TITLE \
        $LAYOUT_DIR/rss2.sh > "$_DIST/feed.xml"

    else
      # This is the generation for paged indexes, i.e. page/*
      IndexList=$(join_by '✂︎' "${IndexList[@]}")
      LastList=$IndexList # this is used in later loop iterations
      mkdir -p $_DIST/page
      LIST="$IndexList" \
	URL_PREFIX=".." \
        PAGE_NUM=$page \
        PAGE_OLD=$PAGE_OLD \
        PAGE_NEW=$PAGE_NEW \
        TAGNAME=$_TAGNAME \
        BLOG_HOST=$BLOG_HOST \
        BLOG_TITLE=$BLOG_TITLE \
        $LAYOUT_DIR/index.sh > "$_DIST/page/${page}.html"
    fi

    # Reset array for a new page
    unset IndexList

  fi

}
