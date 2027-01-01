/**
 * The sky's field: the integer hash, value noise, three-octave fBm, the field
 * build, its sampling, and the whole-sheet paint pass.
 *
 * The field is computed once per layout and seed; each frame only
 * re-quantises it:
 *
 *   1. sampling is interpolated, never rounded;
 *   2. the field is periodic in x, so the drift wraps with no pop;
 *   3. tone bands are dithered, so a boundary spreads across neighbouring
 *      blocks;
 *   4. the cloud quantiser only ever emits indices into the active theme's
 *      ramp.
 */

import { BAYER4, rampIndex, toneIndex } from "./sky-tone.mjs";

/** Positive modulo wrapping `value` into `[0, period)`. */
export function wrap(value, period) {
  const wrapped = value % period;
  return wrapped < 0 ? wrapped + period : wrapped + 0;
}

/**
 * Integer hash. `x` wraps on the lattice period, which is what makes the
 * field tile seamlessly in x.
 */
export function hash(x, y, seed, periodX, periodY = 0) {
  const hx = wrap(x, periodX);
  const hy = periodY ? wrap(y, periodY) : y | 0;
  let h =
    Math.imul(hx, 374761393) ^
    Math.imul(hy, 668265263) ^
    Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Value noise with smoothstep interpolation between lattice corners. */
function valueNoise(x, y, seed, periodX, periodY = 0) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);

  const a = hash(xi, yi, seed, periodX, periodY);
  const b = hash(xi + 1, yi, seed, periodX, periodY);
  const c = hash(xi, yi + 1, seed, periodX, periodY);
  const d = hash(xi + 1, yi + 1, seed, periodX, periodY);

  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}

/** Sum of octaves; the caller decides how many. */
export function fbm(x, y, seed, periodX, octaves = 3, periodY = 0) {
  let sum = 0;
  let amplitude = 0.5;
  let frequency = 1;
  let normaliser = 0;

  for (let i = 0; i < octaves; i += 1) {
    sum +=
      amplitude *
      valueNoise(
        x * frequency,
        y * frequency,
        seed + i * 101,
        periodX,
        periodY,
      );
    normaliser += amplitude;
    amplitude *= 0.5;
    frequency *= 2;
  }

  return sum / normaliser;
}

/** The evolution field's feature size as a multiple of `scale`, when a
 * caller does not give one. */
export const EVOLVE_SCALE_RATIO = 1.8;

/** Evolution drift speed in cells/s at `evolveSpeed = 100`. */
export const EVOLVE_DRIFT_X = 42;

/** Bias scale applied to `(config.sky / 100 - 0.5)`. */
export const SKY_BIAS_SCALE = 0.7;

/** Maximum horizontal warp amplitude in cells at `warp = 100`. */
export const WARP_CELLS_MAX = 14;

/** Maximum warp phase speed in rad/s at `warpSpeed = 100`. */
export const WARP_SPEED_MAX = 0.8;

/** Row frequency of the horizontal warp sine wave, in rad/row. */
export const WARP_ROW_FREQUENCY = 0.055;

const EVOLVE = Object.freeze({
  scaleRatio: EVOLVE_SCALE_RATIO, // × the sky's feature size, when evolveScale is not given
  octaves: 2,
  amount: 1, // half the bias at evolve = 100; the paint pass applies it twice
  driftX: EVOLVE_DRIFT_X, // cells/s at evolveSpeed = 100
});

const GUTTER = 16;

function fillBlendRow(
  latticeRow,
  blendRow,
  latticeY,
  seed,
  periodX,
  periodY,
  hx0,
  hx1,
  u,
  uInv,
) {
  for (let hx = 0; hx < periodX; hx += 1) {
    latticeRow[hx] = hash(hx, latticeY, seed, periodX, periodY);
  }
  for (let x = 0; x < blendRow.length; x += 1) {
    blendRow[x] = latticeRow[hx0[x]] * uInv[x] + latticeRow[hx1[x]] * u[x];
  }
}

/**
 * Fill a Float32Array grid with multi-octave value noise, precomputing
 * per-octave horizontal lattice lookups and caching active vertical lattice
 * rows and horizontal blends across adjacent scanlines.
 */
function buildFbmGrid({
  output,
  width,
  height,
  stepX,
  stepY,
  yOffset = 0,
  seed,
  periodX,
  periodY = 0,
  octaves = 3,
  computeMean = false,
}) {
  const states = [];
  let amplitude = 0.5;
  let frequency = 1;
  let normaliser = 0;

  for (let i = 0; i < octaves; i += 1) {
    const hx0 = new Int32Array(width);
    const hx1 = new Int32Array(width);
    const u = new Float64Array(width);
    const uInv = new Float64Array(width);

    for (let x = 0; x < width; x += 1) {
      const sx = x * stepX * frequency;
      const xi = Math.floor(sx);
      const xf = sx - xi;
      const ux = xf * xf * (3 - 2 * xf);
      hx0[x] = wrap(xi, periodX);
      hx1[x] = wrap(xi + 1, periodX);
      u[x] = ux;
      uInv[x] = 1 - ux;
    }

    states.push({
      amplitude,
      frequency,
      seed: seed + i * 101,
      hx0,
      hx1,
      u,
      uInv,
      latticeTop: new Float64Array(periodX),
      latticeBot: new Float64Array(periodX),
      blendTop: new Float64Array(width),
      blendBot: new Float64Array(width),
      cachedYi: NaN,
      v: 0,
      vInv: 1,
    });

    normaliser += amplitude;
    amplitude *= 0.5;
    frequency *= 2;
  }

  let meanSum = 0;

  for (let y = 0; y < height; y += 1) {
    const vy = (y - yOffset) * stepY;

    for (let i = 0; i < octaves; i += 1) {
      const oct = states[i];
      const sy = vy * oct.frequency;
      const yi = Math.floor(sy);
      const yf = sy - yi;
      const v = yf * yf * (3 - 2 * yf);
      oct.v = v;
      oct.vInv = 1 - v;

      if (yi !== oct.cachedYi) {
        if (yi === oct.cachedYi + 1) {
          const prevLatticeTop = oct.latticeTop;
          oct.latticeTop = oct.latticeBot;
          oct.latticeBot = prevLatticeTop;

          const prevBlendTop = oct.blendTop;
          oct.blendTop = oct.blendBot;
          oct.blendBot = prevBlendTop;

          fillBlendRow(
            oct.latticeBot,
            oct.blendBot,
            yi + 1,
            oct.seed,
            periodX,
            periodY,
            oct.hx0,
            oct.hx1,
            oct.u,
            oct.uInv,
          );
        } else {
          fillBlendRow(
            oct.latticeTop,
            oct.blendTop,
            yi,
            oct.seed,
            periodX,
            periodY,
            oct.hx0,
            oct.hx1,
            oct.u,
            oct.uInv,
          );
          fillBlendRow(
            oct.latticeBot,
            oct.blendBot,
            yi + 1,
            oct.seed,
            periodX,
            periodY,
            oct.hx0,
            oct.hx1,
            oct.u,
            oct.uInv,
          );
        }
        oct.cachedYi = yi;
      }
    }

    const row = y * width;

    if (octaves === 3 && !computeMean) {
      const o0 = states[0];
      const o1 = states[1];
      const o2 = states[2];
      const a0 = o0.amplitude;
      const a1 = o1.amplitude;
      const a2 = o2.amplitude;
      const b0t = o0.blendTop;
      const b0b = o0.blendBot;
      const v0 = o0.v;
      const v0i = o0.vInv;
      const b1t = o1.blendTop;
      const b1b = o1.blendBot;
      const v1 = o1.v;
      const v1i = o1.vInv;
      const b2t = o2.blendTop;
      const b2b = o2.blendBot;
      const v2 = o2.v;
      const v2i = o2.vInv;

      for (let x = 0; x < width; x += 1) {
        const sum =
          a0 * (b0t[x] * v0i + b0b[x] * v0) +
          a1 * (b1t[x] * v1i + b1b[x] * v1) +
          a2 * (b2t[x] * v2i + b2b[x] * v2);
        output[row + x] = sum / normaliser;
      }
    } else if (octaves === 2 && computeMean) {
      const o0 = states[0];
      const o1 = states[1];
      const a0 = o0.amplitude;
      const a1 = o1.amplitude;
      const b0t = o0.blendTop;
      const b0b = o0.blendBot;
      const v0 = o0.v;
      const v0i = o0.vInv;
      const b1t = o1.blendTop;
      const b1b = o1.blendBot;
      const v1 = o1.v;
      const v1i = o1.vInv;

      for (let x = 0; x < width; x += 1) {
        const value =
          (a0 * (b0t[x] * v0i + b0b[x] * v0) +
            a1 * (b1t[x] * v1i + b1b[x] * v1)) /
          normaliser;
        output[row + x] = value;
        meanSum += value;
      }
    } else {
      for (let x = 0; x < width; x += 1) {
        let sum = 0;
        for (let i = 0; i < octaves; i += 1) {
          const oct = states[i];
          sum +=
            oct.amplitude *
            (oct.blendTop[x] * oct.vInv + oct.blendBot[x] * oct.v);
        }
        const value = sum / normaliser;
        output[row + x] = value;
        if (computeMean) meanSum += value;
      }
    }
  }

  return computeMean && width * height > 0 ? meanSum / (width * height) : 0;
}

/**
 * Build one period of the field, once per layout and seed.
 *
 * `width` is `cols + 2 * GUTTER + 2` cells: room for the widest warp on both
 * sides. The lattice period is rounded to whole noise cells, and the x step
 * is chosen so the buffer is exactly one period wide. Adding `periodX` to a
 * sample in lattice units therefore returns the same value.
 *
 * `margin` builds extra rows above and below the visible band, so the whole sky
 * can be slid up or down without wrapping and without changing a single value
 * in the band the page shows. The text of the field is unchanged by a margin:
 * row `y + margin` is row `y` of a field built without one.
 *
 * The evolution field is a second, much larger noise field that decides where
 * tone thresholds are pushed up and pulled down. It is sampled by the same
 * machinery, with features `evolveScale` CSS px wide, drifting on both axes at
 * a rate set by `evolveSpeed` and `evolveTilt`. Because it varies across the
 * plane, masses swell in one place while they thin in another; because it
 * drifts continuously, no fixed spot breathes in and out.
 */
export function build({
  cols,
  rows,
  cellPx,
  config = {},
  scale = config.scale,
  seed = config.seed,
  evolveScale = config.evolveScale ?? scale * EVOLVE.scaleRatio,
  margin = 0,
  originY = 0,
  extraRows = 0,
}) {
  const width = cols + 2 * GUTTER + 2;
  const height = rows + 2 * margin + extraRows;
  const periodX = Math.max(2, Math.round((width * cellPx) / scale));
  const stepX = periodX / width;
  const stepY = cellPx / scale;
  const data = new Float32Array(width * height);

  // Row `margin` is lattice row `originY`, so the band the page shows is the
  // same sky with or without a margin, whichever way the lift goes.
  buildFbmGrid({
    output: data,
    width,
    height,
    stepX,
    stepY,
    yOffset: margin - originY,
    seed,
    periodX,
    octaves: 3,
  });

  // The flow is periodic on both axes, so it can drift in y forever without a
  // seam where the buffer wraps. It repeats after one buffer height, as the
  // sky does after one width.
  const evolvePeriod = Math.max(2, Math.round((width * cellPx) / evolveScale));
  const evolvePeriodY = Math.max(2, Math.round((rows * cellPx) / evolveScale));
  const evolveStepX = evolvePeriod / width;
  const evolveStepY = evolvePeriodY / rows;
  const evolve = new Float32Array(width * rows);

  const evolveMean = buildFbmGrid({
    output: evolve,
    width,
    height: rows,
    stepX: evolveStepX,
    stepY: evolveStepY,
    seed: seed + 7919,
    periodX: evolvePeriod,
    periodY: evolvePeriodY,
    octaves: EVOLVE.octaves,
    computeMean: true,
  });

  // Centre it. Evolution should move coverage from one region to another, not
  // take white away from the sky as a whole.
  for (let i = 0; i < evolve.length; i += 1) evolve[i] -= evolveMean;

  const layer = {
    data,
    evolve,
    width,
    cols,
    rows,
    height,
    margin,
    originY,
    periodX,
    evolvePeriod,
    evolvePeriodY,
    cellPx,
    scale,
    evolveScale,
    seed,
  };

  layer.paint = (frame) => paintField(layer, frame);

  return layer;
}

/** Read the field with x wrapped, so the period is continuous. */
export function sampleField(field, x, y) {
  const column = wrap(x, field.width);
  const row = wrap(y, field.height);
  return field.data[row * field.width + column];
}

/** Read the evolution field, wrapped on both axes. */
export function sampleEvolve(field, x, y) {
  const column = wrap(x, field.width);
  const row = wrap(y, field.rows);
  return field.evolve[row * field.width + column];
}

/**
 * Re-quantise the field into RGBA for one frame. No noise is evaluated here.
 *
 * `offset` is the drift in cells; `time` is seconds of animation. Both are
 * interpolated into the field, never rounded. `offsetY` pans the whole sky up
 * (+) or down (-), also in cells, within the margin the field was built with;
 * it stops at the edge rather than repeating.
 *
 * `bands`, when the frame carries one, records the tone each block landed on
 * so later layers can read the sheet's occlusion.
 */
function paintField(field, frame) {
  const { data, evolve: flow, width, rows, height, margin } = field;
  const { pixels, cols, config, time, offset, offsetY, ramp, tones } = frame;
  const { bands } = frame;
  const bandThresholds = frame.bandThresholds;
  const dither = frame.dither;

  const evolve = config.evolve / 100;
  const evolveSpeed = config.evolveSpeed / 100;
  const evolveTilt = config.evolveTilt / 100;
  const gain = config.gain;
  const fallBase = config.falloff / 100;
  const skyBias = (config.sky / 100 - 0.5) * SKY_BIAS_SCALE;
  const evolveBias = evolve * EVOLVE.amount;

  const warpCells = (config.warp / 100) * WARP_CELLS_MAX;
  const warpSpeed = (config.warpSpeed / 100) * WARP_SPEED_MAX;
  const drift = wrap(offset, width);

  // The evolution field keeps its own clock, and drifts on both axes so the
  // pattern passes rather than pulses. Sampling it per cell is what makes the
  // swelling local: it pushes the thresholds up in one place and pulls them
  // down in another.
  const evolveShiftX = wrap(time * evolveSpeed * EVOLVE.driftX, width);
  const evolveWhole = Math.floor(evolveShiftX);
  const evolveFraction = evolveShiftX - evolveWhole;
  const evolveInverse = 1 - evolveFraction;
  const evolveShiftY = time * evolveSpeed * EVOLVE.driftX * evolveTilt;
  const lift = margin + offsetY;

  const bandCount = bandThresholds.length + 1;
  const palette = new Uint8Array(bandCount * 3);
  for (let b = 0; b < bandCount; b += 1) {
    const colour = ramp[rampIndex(b, tones)];
    const p = b * 3;
    palette[p] = colour[0];
    palette[p + 1] = colour[1];
    palette[p + 2] = colour[2];
  }

  const hasEvolve = evolveBias > 0;
  const hasBands = Boolean(bands);
  const evolveStart = hasEvolve ? wrap(evolveWhole, width) : 0;

  let pixel = 0;
  let bandIndex = 0;
  for (let y = 0; y < rows; y += 1) {
    const depth = rows > 1 ? y / (rows - 1) : 0;
    const falloffBias = fallBase * depth * 0.55;
    const sampleOffset =
      drift + warpCells * Math.sin(y * WARP_ROW_FREQUENCY + time * warpSpeed);
    const whole = Math.floor(sampleOffset);
    const fraction = sampleOffset - whole;
    const inverse = 1 - fraction;
    const ditherRow = (y & 3) * 4;

    // The sky pans vertically by sampling between two rows, so a fractional
    // lift is smooth. With no lift the second row is not read at all.
    const skyY = Math.min(Math.max(lift + y, 0), height - 1);
    const skyRow = Math.floor(skyY);
    const skyDepth = skyY - skyRow;
    const skyUp = 1 - skyDepth;
    const flatSky = skyDepth === 0;
    const skyRowData = skyRow * width;
    const skyNextData = Math.min(skyRow + 1, height - 1) * width;

    let a = whole % width;
    if (a < 0) a += width;
    let b = a + 1;
    if (b >= width) b -= width;

    if (hasEvolve) {
      // The flow is interpolated between two rows, then between two columns, so
      // it slides smoothly instead of stepping one block at a time.
      const flowY = wrap(evolveShiftY + y, rows);
      const flowRow = Math.floor(flowY) % rows;
      const flowNext = (flowRow + 1) % rows;
      const flowDepth = flowY - Math.floor(flowY);
      const flowUp = 1 - flowDepth;
      const flowRowData = flowRow * width;
      const flowNextData = flowNext * width;

      let ea = evolveStart;
      let eb = ea + 1;
      if (eb >= width) eb -= width;

      if (flatSky) {
        for (let x = 0; x < cols; x += 1) {
          let value =
            data[skyRowData + a] * inverse + data[skyRowData + b] * fraction;
          value = (value - 0.5) * gain + 0.5 - falloffBias - skyBias;

          const here =
            (flow[flowRowData + ea] * evolveInverse +
              flow[flowRowData + eb] * evolveFraction) *
              flowUp +
            (flow[flowNextData + ea] * evolveInverse +
              flow[flowNextData + eb] * evolveFraction) *
              flowDepth;
          value -= here * 2 * evolveBias;

          if (value < 0) value = 0;
          else if (value > 1) value = 1;
          value = value * value * (3 - 2 * value);

          const band = toneIndex(
            value,
            bandThresholds,
            dither,
            BAYER4[ditherRow + (x & 3)],
          );
          if (hasBands) bands[bandIndex] = band;
          bandIndex += 1;

          const p = band * 3;
          pixels[pixel] = palette[p];
          pixels[pixel + 1] = palette[p + 1];
          pixels[pixel + 2] = palette[p + 2];
          pixels[pixel + 3] = 255;
          pixel += 4;

          a = b;
          b = a + 1;
          if (b >= width) b -= width;
          ea = eb;
          eb = ea + 1;
          if (eb >= width) eb -= width;
        }
      } else {
        for (let x = 0; x < cols; x += 1) {
          const top =
            data[skyRowData + a] * inverse + data[skyRowData + b] * fraction;
          const bottom =
            data[skyNextData + a] * inverse + data[skyNextData + b] * fraction;
          let value = top * skyUp + bottom * skyDepth;
          value = (value - 0.5) * gain + 0.5 - falloffBias - skyBias;

          const here =
            (flow[flowRowData + ea] * evolveInverse +
              flow[flowRowData + eb] * evolveFraction) *
              flowUp +
            (flow[flowNextData + ea] * evolveInverse +
              flow[flowNextData + eb] * evolveFraction) *
              flowDepth;
          value -= here * 2 * evolveBias;

          if (value < 0) value = 0;
          else if (value > 1) value = 1;
          value = value * value * (3 - 2 * value);

          const band = toneIndex(
            value,
            bandThresholds,
            dither,
            BAYER4[ditherRow + (x & 3)],
          );
          if (hasBands) bands[bandIndex] = band;
          bandIndex += 1;

          const p = band * 3;
          pixels[pixel] = palette[p];
          pixels[pixel + 1] = palette[p + 1];
          pixels[pixel + 2] = palette[p + 2];
          pixels[pixel + 3] = 255;
          pixel += 4;

          a = b;
          b = a + 1;
          if (b >= width) b -= width;
          ea = eb;
          eb = ea + 1;
          if (eb >= width) eb -= width;
        }
      }
    } else if (flatSky) {
      for (let x = 0; x < cols; x += 1) {
        let value =
          data[skyRowData + a] * inverse + data[skyRowData + b] * fraction;
        value = (value - 0.5) * gain + 0.5 - falloffBias - skyBias;

        if (value < 0) value = 0;
        else if (value > 1) value = 1;
        value = value * value * (3 - 2 * value);

        const band = toneIndex(
          value,
          bandThresholds,
          dither,
          BAYER4[ditherRow + (x & 3)],
        );
        if (hasBands) bands[bandIndex] = band;
        bandIndex += 1;

        const p = band * 3;
        pixels[pixel] = palette[p];
        pixels[pixel + 1] = palette[p + 1];
        pixels[pixel + 2] = palette[p + 2];
        pixels[pixel + 3] = 255;
        pixel += 4;

        a = b;
        b = a + 1;
        if (b >= width) b -= width;
      }
    } else {
      for (let x = 0; x < cols; x += 1) {
        const top =
          data[skyRowData + a] * inverse + data[skyRowData + b] * fraction;
        const bottom =
          data[skyNextData + a] * inverse + data[skyNextData + b] * fraction;
        let value = top * skyUp + bottom * skyDepth;
        value = (value - 0.5) * gain + 0.5 - falloffBias - skyBias;

        if (value < 0) value = 0;
        else if (value > 1) value = 1;
        value = value * value * (3 - 2 * value);

        const band = toneIndex(
          value,
          bandThresholds,
          dither,
          BAYER4[ditherRow + (x & 3)],
        );
        if (hasBands) bands[bandIndex] = band;
        bandIndex += 1;

        const p = band * 3;
        pixels[pixel] = palette[p];
        pixels[pixel + 1] = palette[p + 1];
        pixels[pixel + 2] = palette[p + 2];
        pixels[pixel + 3] = 255;
        pixel += 4;

        a = b;
        b = a + 1;
        if (b >= width) b -= width;
      }
    }
  }
}
