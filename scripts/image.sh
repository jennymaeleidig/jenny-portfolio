#!/usr/bin/env bash
# Read intrinsic pixel dimensions (width height) from PNG, JPEG, WebP, and SVG
# image headers using standard POSIX tools (dd, od, awk) and Bash 3.2 syntax.

# Parse PNG (IHDR) or WebP (VP8 / VP8L / VP8X) from the first 30 bytes.
_image_dims_png_or_webp() {
  local file=$1
  dd if="$file" bs=30 count=1 2>/dev/null | od -An -tu1 -v | LC_ALL=C awk '
    {
      for (i = 1; i <= NF; i++) {
        b[n++] = $i + 0
      }
    }
    END {
      # PNG: 8-byte signature + IHDR chunk (24 bytes minimum)
      if (n >= 24 &&
          b[0] == 137 && b[1] == 80 && b[2] == 78 && b[3] == 71 &&
          b[4] == 13  && b[5] == 10 && b[6] == 26 && b[7] == 10 &&
          b[12] == 73 && b[13] == 72 && b[14] == 68 && b[15] == 82) {
        w = ((b[16] * 256 + b[17]) * 256 + b[18]) * 256 + b[19]
        h = ((b[20] * 256 + b[21]) * 256 + b[22]) * 256 + b[23]
        if (w > 0 && h > 0) {
          printf "%d %d\n", w, h
          exit 0
        }
        exit 1
      }

      # WebP: RIFF....WEBP
      if (n >= 20 &&
          b[0] == 82 && b[1] == 73 && b[2] == 70 && b[3] == 70 &&
          b[8] == 87 && b[9] == 69 && b[10] == 66 && b[11] == 80) {
        # VP8  (lossy keyframe)
        if (n >= 30 &&
            b[12] == 86 && b[13] == 80 && b[14] == 56 && b[15] == 32 &&
            b[23] == 157 && b[24] == 1 && b[25] == 42) {
          w = b[26] + (b[27] % 64) * 256
          h = b[28] + (b[29] % 64) * 256
          if (w > 0 && h > 0) {
            printf "%d %d\n", w, h
            exit 0
          }
          exit 1
        }
        # VP8L (lossless)
        if (n >= 25 &&
            b[12] == 86 && b[13] == 80 && b[14] == 56 && b[15] == 76 &&
            b[20] == 47) {
          w = b[21] + (b[22] % 64) * 256 + 1
          h = int(b[22] / 64) + b[23] * 4 + (b[24] % 16) * 1024 + 1
          if (w > 0 && h > 0) {
            printf "%d %d\n", w, h
            exit 0
          }
          exit 1
        }
        # VP8X (extended canvas)
        if (n >= 30 &&
            b[12] == 86 && b[13] == 80 && b[14] == 56 && b[15] == 88) {
          w = b[24] + b[25] * 256 + b[26] * 65536 + 1
          h = b[27] + b[28] * 256 + b[29] * 65536 + 1
          if (w > 0 && h > 0) {
            printf "%d %d\n", w, h
            exit 0
          }
          exit 1
        }
      }

      exit 1
    }
  '
}

# Parse JPEG Start-Of-Frame (SOF) dimensions by walking marker segments.
# Drains stdin after finding SOF so upstream od never sees SIGPIPE under pipefail.
_image_dims_jpeg() {
  local file=$1
  od -An -tu1 -v "$file" | LC_ALL=C awk '
    BEGIN {
      state = 0
      # 0: SOI byte 0 (0xFF)
      # 1: SOI byte 1 (0xD8)
      # 2: expect marker prefix 0xFF
      # 3: expect marker code (skip extra 0xFF fill bytes)
      # 4: read segment length high byte
      # 5: read segment length low byte
      # 6: skip non-SOF payload bytes
      # 7: read SOF payload bytes (precision, H_hi, H_lo, W_hi, W_lo)
      found = 0
      failed = 0
      is_sof = 0
      skip = 0
      sof_pos = 0
    }
    found || failed { next }
    {
      for (i = 1; i <= NF; i++) {
        v = $i + 0
        if (state == 0) {
          if (v != 255) { failed = 1; break }
          state = 1
        } else if (state == 1) {
          if (v != 216) { failed = 1; break }
          state = 2
        } else if (state == 2) {
          if (v == 255) {
            state = 3
          } else {
            failed = 1; break
          }
        } else if (state == 3) {
          if (v == 255) {
            continue
          }
          # Standalone markers without length (RST0..7, SOI, TEM)
          if (v == 0 || v == 1 || (v >= 208 && v <= 216)) {
            state = 2
            continue
          }
          # EOI (0xD9) or SOS (0xDA) before SOF means no dimensions found
          if (v == 217 || v == 218) {
            failed = 1; break
          }
          # SOF markers: C0..C3, C5..C7, C9..CB, CD..CF
          if ((v >= 192 && v <= 195) ||
              (v >= 197 && v <= 199) ||
              (v >= 201 && v <= 203) ||
              (v >= 205 && v <= 207)) {
            is_sof = 1
          } else {
            is_sof = 0
          }
          state = 4
        } else if (state == 4) {
          seg_len = v * 256
          state = 5
        } else if (state == 5) {
          seg_len += v
          if (seg_len < 2) { failed = 1; break }
          if (is_sof) {
            if (seg_len < 7) { failed = 1; break }
            sof_pos = 0
            state = 7
          } else {
            skip = seg_len - 2
            state = (skip > 0 ? 6 : 2)
          }
        } else if (state == 6) {
          skip--
          if (skip == 0) state = 2
        } else if (state == 7) {
          sof_pos++
          if (sof_pos == 2) h = v * 256
          else if (sof_pos == 3) h += v
          else if (sof_pos == 4) w = v * 256
          else if (sof_pos == 5) {
            w += v
            if (w > 0 && h > 0) {
              found = 1
            } else {
              failed = 1
            }
            break
          }
        }
      }
    }
    END {
      if (found) {
        printf "%d %d\n", w, h
        exit 0
      }
      exit 1
    }
  '
}

# Parse SVG opening <svg ...> tag width/height attributes, falling back to viewBox.
_image_dims_svg() {
  local file=$1
  LC_ALL=C awk '
    function parse_px(str,   val) {
      if (str ~ /^[0-9]+(\.[0-9]+)?(px)?$/) {
        val = str
        sub(/px$/, "", val)
        return int(val + 0.5)
      }
      return 0
    }
    function extract_attr(tag, attr,   re, s, q, rest, pos) {
      # Match attribute preceded by whitespace so e.g. stroke-width is ignored
      re = "[[:space:]]" attr "[[:space:]]*=[[:space:]]*[\"'\'']"
      if (!match(tag, re)) return ""
      s = substr(tag, RSTART, RLENGTH)
      q = substr(s, length(s), 1)
      rest = substr(tag, RSTART + RLENGTH)
      pos = index(rest, q)
      if (pos == 0) return ""
      return substr(rest, 1, pos - 1)
    }
    {
      if (!in_svg) {
        idx = index($0, "<svg")
        if (idx > 0) {
          # Ensure <svg is followed by whitespace, >, or end of line
          after = substr($0, idx + 4, 1)
          if (after == "" || after ~ /[[:space:]>\/]/) {
            in_svg = 1
            chunk = substr($0, idx)
          }
        }
      } else {
        chunk = $0
      }
      if (in_svg) {
        gt = index(chunk, ">")
        if (gt > 0) {
          tag = tag " " substr(chunk, 1, gt)
          done = 1
          exit 0
        } else {
          tag = tag " " chunk
        }
      }
    }
    END {
      if (!done) exit 1
      w_raw = extract_attr(tag, "width")
      h_raw = extract_attr(tag, "height")
      w = parse_px(w_raw)
      h = parse_px(h_raw)
      if (w > 0 && h > 0) {
        printf "%d %d\n", w, h
        exit 0
      }
      vb = extract_attr(tag, "viewBox")
      if (vb != "") {
        gsub(/,/, " ", vb)
        n = split(vb, parts, /[[:space:]]+/)
        # Filter out empty leading/trailing tokens from split
        c = 0
        for (i = 1; i <= n; i++) {
          if (parts[i] != "") vals[++c] = parts[i]
        }
        if (c == 4 &&
            vals[3] ~ /^[0-9]+(\.[0-9]+)?$/ &&
            vals[4] ~ /^[0-9]+(\.[0-9]+)?$/) {
          w = int(vals[3] + 0.5)
          h = int(vals[4] + 0.5)
          if (w > 0 && h > 0) {
            printf "%d %d\n", w, h
            exit 0
          }
        }
      }
      exit 1
    }
  ' "$file"
}

# Print "<width> <height>" for a PNG, JPEG, WebP, or SVG file, or fail.
image_dimensions() {
  local file=$1 magic
  [[ -f $file && -r $file ]] || return 1

  # Inspect the first 2 bytes to dispatch without scanning non-JPEG files.
  magic=$(dd if="$file" bs=2 count=1 2>/dev/null | od -An -tu1 -v | LC_ALL=C awk '{ printf "%d %d", $1+0, $2+0 }')
  case $magic in
    "137 80" | "82 73")
      _image_dims_png_or_webp "$file"
      ;;
    "255 216")
      _image_dims_jpeg "$file"
      ;;
    *)
      _image_dims_svg "$file"
      ;;
  esac
}

if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
  set -euo pipefail
  (($# == 1)) || {
    echo "usage: image.sh <file>" >&2
    exit 2
  }
  image_dimensions "$1"
fi
