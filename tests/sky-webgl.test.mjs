// The WebGL2 adapter's creation seam, exercised without a GL context: when
// there is no context to be had, the page falls back to the CPU adapter.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  BAYER4,
  BIRD_INK,
  SKY_DEFAULTS,
  STAR_DIM,
  STAR_THRESHOLDS,
  STAR_TINTS,
  createScene,
  rampAt,
  thresholds,
} from "../assets/sky-core.mjs";
import { createWebglRenderer } from "../assets/sky-webgl.mjs";

const TAU = Math.PI * 2;

function canvasReturning(value) {
  const calls = [];
  return {
    calls,
    getContext(kind, attributes) {
      calls.push([kind, attributes]);
      return value;
    },
    addEventListener() {},
  };
}

function createFakeWebgl2({
  failVertexCompile = false,
  failFragmentCompile = false,
  failLink = false,
  shaderLog = "mock shader compile error",
  programLog = "mock program link error",
  readPixels = null,
} = {}) {
  let nextId = 1;
  let activeUnit = 0x84c0;
  let activeProgram = null;
  let activeVao = null;
  let unpackAlignment = 4;

  const boundTextures = new Map();
  const textureMeta = new Map();

  const state = {
    shaders: [],
    deletedShaders: [],
    programs: [],
    deletedPrograms: [],
    vaos: [],
    textures: [],
    deletedTextures: [],
    textureOps: [],
    uploads: [],
    uniforms: new Map(),
    viewports: [],
    draws: [],
    readPixelsCalls: [],
    boundTextures,
  };

  const gl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    TEXTURE_2D: 0x0de1,
    TEXTURE0: 0x84c0,
    TEXTURE1: 0x84c1,
    TEXTURE2: 0x84c2,
    RG8: 0x822b,
    RGBA8: 0x8058,
    RG: 0x8227,
    RGBA: 0x1908,
    UNSIGNED_BYTE: 0x1401,
    UNPACK_ALIGNMENT: 0x0cf5,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    NEAREST: 0x2600,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    REPEAT: 0x2901,
    CLAMP_TO_EDGE: 0x812f,
    TRIANGLES: 0x0004,

    createShader(type) {
      const shader = { kind: "shader", id: nextId++, type, source: "" };
      state.shaders.push(shader);
      return shader;
    },
    shaderSource(shader, source) {
      shader.source = source;
    },
    compileShader() {},
    getShaderParameter(shader, pname) {
      if (pname !== gl.COMPILE_STATUS) return true;
      if (shader.type === gl.VERTEX_SHADER && failVertexCompile) return false;
      if (shader.type === gl.FRAGMENT_SHADER && failFragmentCompile) {
        return false;
      }
      return true;
    },
    getShaderInfoLog() {
      return shaderLog;
    },
    deleteShader(shader) {
      state.deletedShaders.push(shader);
    },

    createProgram() {
      const program = { kind: "program", id: nextId++, attached: [] };
      state.programs.push(program);
      return program;
    },
    attachShader(program, shader) {
      program.attached.push(shader);
    },
    linkProgram() {},
    getProgramParameter(_program, pname) {
      if (pname === gl.LINK_STATUS && failLink) return false;
      return true;
    },
    getProgramInfoLog() {
      return programLog;
    },
    deleteProgram(program) {
      state.deletedPrograms.push(program);
    },
    useProgram(program) {
      activeProgram = program;
    },
    getUniformLocation(program, name) {
      return { program, name };
    },

    createVertexArray() {
      const vao = { kind: "vao", id: nextId++ };
      state.vaos.push(vao);
      return vao;
    },
    bindVertexArray(vao) {
      activeVao = vao;
    },

    createTexture() {
      const texture = { kind: "texture", id: nextId++ };
      state.textures.push(texture);
      state.textureOps.push({ op: "create", texture });
      return texture;
    },
    deleteTexture(texture) {
      state.deletedTextures.push(texture);
      state.textureOps.push({ op: "delete", texture });
    },
    activeTexture(unit) {
      activeUnit = unit;
    },
    bindTexture(_target, texture) {
      boundTextures.set(activeUnit, texture);
    },
    texStorage2D(_target, levels, internalFormat, width, height) {
      const texture = boundTextures.get(activeUnit);
      textureMeta.set(texture, { levels, internalFormat, width, height });
    },
    texParameteri(_target, pname, param) {
      const texture = boundTextures.get(activeUnit);
      const meta = textureMeta.get(texture) ?? {};
      meta.params = meta.params ?? {};
      meta.params[pname] = param;
      textureMeta.set(texture, meta);
    },
    pixelStorei(pname, param) {
      if (pname === gl.UNPACK_ALIGNMENT) unpackAlignment = param;
    },
    texSubImage2D(
      target,
      level,
      xoffset,
      yoffset,
      width,
      height,
      format,
      type,
      pixels,
    ) {
      const texture = boundTextures.get(activeUnit);
      const meta = textureMeta.get(texture) ?? {};
      state.uploads.push({
        texture,
        target,
        level,
        xoffset,
        yoffset,
        width,
        height,
        format,
        type,
        internalFormat: meta.internalFormat,
        unpackAlignment,
        pixels: new Uint8Array(pixels),
      });
    },

    uniform1i(loc, value) {
      state.uniforms.set(loc.name, value);
    },
    uniform1f(loc, value) {
      state.uniforms.set(loc.name, value);
    },
    uniform3f(loc, x, y, z) {
      state.uniforms.set(loc.name, [x, y, z]);
    },
    uniform4i(loc, x, y, z, w) {
      state.uniforms.set(loc.name, [x, y, z, w]);
    },
    uniform1fv(loc, values) {
      state.uniforms.set(loc.name, Array.from(values));
    },
    uniform3fv(loc, values) {
      state.uniforms.set(loc.name, Array.from(values));
    },
    uniform4fv(loc, values) {
      state.uniforms.set(loc.name, Array.from(values));
    },

    viewport(x, y, width, height) {
      state.viewports.push([x, y, width, height]);
    },
    drawArrays(mode, first, count) {
      state.draws.push({
        mode,
        first,
        count,
        program: activeProgram,
        vao: activeVao,
      });
    },
    readPixels(x, y, width, height, format, type, dst) {
      state.readPixelsCalls.push({ x, y, width, height, format, type });
      if (readPixels) {
        readPixels(dst, { x, y, width, height, format, type });
      }
    },
  };

  return { gl, state };
}

function createFakeCanvas(gl) {
  const calls = [];
  const listeners = new Map();
  return {
    calls,
    getContext(kind, attributes) {
      calls.push([kind, attributes]);
      return gl;
    },
    addEventListener(type, listener) {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    },
    dispatch(type, event = {}) {
      for (const listener of listeners.get(type) ?? []) {
        listener(event);
      }
    },
  };
}

function close(actual, expected, message, epsilon = 1e-6) {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `${message}: expected ${expected}, got ${actual}`,
  );
}

test("the GPU adapter is absent when there is no canvas", () => {
  assert.equal(createWebglRenderer({}), null);
  assert.equal(createWebglRenderer(), null);
});

test("the GPU adapter is absent when the canvas has no context method", () => {
  assert.equal(createWebglRenderer({ canvas: {} }), null);
});

test("the GPU adapter asks only for WebGL2 and reports its absence", () => {
  const canvas = canvasReturning(null);
  assert.equal(createWebglRenderer({ canvas }), null);
  assert.deepEqual(
    canvas.calls.map(([kind]) => kind),
    ["webgl2"],
  );
});

test("the GPU adapter is absent when requesting WebGL2 throws", () => {
  const canvas = {
    getContext() {
      throw new Error("no context here");
    },
  };
  assert.equal(createWebglRenderer({ canvas }), null);
});

test("shader compile failure deletes the failed shader and throws its log", () => {
  const scene = createScene({
    config: { ...SKY_DEFAULTS, seed: 1, birdSeed: 2 },
    cols: 8,
    rows: 6,
    cellPx: 2,
  });

  {
    const { gl, state } = createFakeWebgl2({
      failVertexCompile: true,
      shaderLog: "bad vertex syntax",
    });
    const renderer = createWebglRenderer({ canvas: createFakeCanvas(gl) });
    assert.throws(
      () => renderer.setScene(scene),
      /sky shader failed to compile: bad vertex syntax/,
    );
    assert.equal(state.shaders.length, 1);
    assert.deepEqual(state.deletedShaders, [state.shaders[0]]);
    assert.equal(state.programs.length, 0);
  }

  {
    const { gl, state } = createFakeWebgl2({
      failFragmentCompile: true,
      shaderLog: "bad fragment syntax",
    });
    const renderer = createWebglRenderer({ canvas: createFakeCanvas(gl) });
    assert.throws(
      () => renderer.setScene(scene),
      /sky shader failed to compile: bad fragment syntax/,
    );
    assert.equal(state.shaders.length, 2);
    assert.deepEqual(state.deletedShaders, [state.shaders[1]]);
    assert.equal(state.programs.length, 0);
  }
});

test("program link failure deletes shaders and program and throws its log", () => {
  const scene = createScene({
    config: { ...SKY_DEFAULTS, seed: 3, birdSeed: 4 },
    cols: 8,
    rows: 6,
    cellPx: 2,
  });
  const { gl, state } = createFakeWebgl2({
    failLink: true,
    programLog: "missing main",
  });
  const renderer = createWebglRenderer({ canvas: createFakeCanvas(gl) });

  assert.throws(
    () => renderer.setScene(scene),
    /sky shader failed to link: missing main/,
  );
  assert.equal(state.shaders.length, 2);
  assert.deepEqual(state.deletedShaders, state.shaders);
  assert.equal(state.programs.length, 1);
  assert.deepEqual(state.deletedPrograms, state.programs);
});

test("setScene packs field, evolve, and star textures into RG8 and RGBA8 bytes", () => {
  const { gl, state } = createFakeWebgl2();
  const renderer = createWebglRenderer({ canvas: createFakeCanvas(gl) });

  // 2x2 grid with known field, evolve, and star payloads including clamping
  // and both star tints.
  const customScene = {
    field: {
      cols: 2,
      rows: 2,
      width: 2,
      height: 2,
      margin: 0,
      data: new Float32Array([-0.25, 0, 0.5, 1.5]),
      evolve: new Float32Array([-2, 0, 2, 6]),
    },
    starLayer: {
      owner: new Int32Array([0, -1, 1, -1]),
      peak: new Float32Array([1, 0, 0.5, 0]),
      tint: new Uint8Array([1, 0, 2, 0]),
      stars: [
        { size: 1, phase: 0 },
        { size: 3, phase: TAU / 2 },
      ],
    },
    birdLayer: null,
    offsetY: 0,
  };

  const surface = renderer.setScene(customScene);
  assert.equal(state.uploads.length, 3);

  const [fieldUpload, evolveUpload, starUpload] = state.uploads;

  assert.equal(fieldUpload.internalFormat, gl.RG8);
  assert.equal(fieldUpload.format, gl.RG);
  assert.equal(fieldUpload.unpackAlignment, 1);
  assert.equal(fieldUpload.width, 2);
  assert.equal(fieldUpload.height, 2);
  // -0.25 -> 0, 0 -> 0, 0.5 -> Math.round(0.5 * 65535) = 32768 (0x8000), 1.5 -> 65535 (0xffff)
  assert.deepEqual(
    [...fieldUpload.pixels],
    [0, 0, 0, 0, 128, 0, 255, 255],
    "packField quantises clamped unit values big-endian into RG8",
  );

  assert.equal(evolveUpload.internalFormat, gl.RG8);
  assert.equal(evolveUpload.format, gl.RG);
  assert.equal(surface.evolve.low, -2);
  assert.equal(surface.evolve.span, 8);
  // (-2 -> 0, 0 -> 0.25 -> 16384 = 0x4000, 2 -> 0.5 -> 32768 = 0x8000, 6 -> 1 -> 65535 = 0xffff)
  assert.deepEqual(
    [...evolveUpload.pixels],
    [0, 0, 64, 0, 128, 0, 255, 255],
    "packEvolve normalises against its min/span range into RG8",
  );

  assert.equal(starUpload.internalFormat, gl.RGBA8);
  assert.equal(starUpload.format, gl.RGBA);
  assert.equal(starUpload.width, 2);
  assert.equal(starUpload.height, 2);
  // cell 0: peak=1 -> 0xffff, tint=1 (bit 0) | size=1 -> 1, phase=0 -> 0
  // cell 1: owner=-1 -> [0, 0, 0, 0]
  // cell 2: peak=0.5 -> 0x8000, tint=2 (bit 4) | size=3 -> 7, phase=TAU/2 -> 128
  // cell 3: owner=-1 -> [0, 0, 0, 0]
  assert.deepEqual(
    [...starUpload.pixels],
    [255, 255, 1, 0, 0, 0, 0, 0, 128, 0, 7, 128, 0, 0, 0, 0],
    "packStars packs peak, tint/size bitfield, and phase into RGBA8",
  );

  // Empty evolve values fall back to low=0, span=1 and null starLayer packs zeroes.
  const emptyScene = {
    field: {
      cols: 1,
      rows: 1,
      width: 1,
      height: 1,
      margin: 0,
      data: new Float32Array([0.25]),
      evolve: new Float32Array([]),
    },
    starLayer: null,
    birdLayer: null,
    offsetY: 0,
  };
  const emptySurface = renderer.setScene(emptyScene);
  assert.equal(emptySurface.evolve.low, 0);
  assert.equal(emptySurface.evolve.span, 1);
  const nullStarUpload = state.uploads.at(-1);
  assert.deepEqual([...nullStarUpload.pixels], [0, 0, 0, 0]);
});

test("repeated setScene deletes all three prior textures before allocating replacements", () => {
  const { gl, state } = createFakeWebgl2();
  const config = { ...SKY_DEFAULTS, seed: 10, birdSeed: 20 };
  const renderer = createWebglRenderer({
    canvas: createFakeCanvas(gl),
    config,
  });

  const sceneA = createScene({ config, cols: 12, rows: 8, cellPx: 2 });
  renderer.setScene(sceneA);

  assert.equal(state.textures.length, 3);
  assert.equal(
    state.deletedTextures.length,
    0,
    "first setScene deletes zero textures",
  );
  const firstBatch = [...state.textures];

  const sceneB = createScene({ config, cols: 14, rows: 8, cellPx: 2 });
  renderer.setScene(sceneB);

  assert.equal(state.textures.length, 6);
  assert.deepEqual(
    state.deletedTextures,
    firstBatch,
    "second setScene deletes all three prior textures",
  );
  assert.deepEqual(
    state.textureOps.slice(3).map((entry) => entry.op),
    ["delete", "delete", "delete", "create", "create", "create"],
    "prior textures are deleted before replacement textures are created",
  );

  const secondBatch = state.textures.slice(3);
  const sceneC = createScene({ config, cols: 14, rows: 10, cellPx: 2 });
  renderer.setScene(sceneC);

  assert.equal(state.textures.length, 9);
  assert.deepEqual(
    state.deletedTextures.slice(3),
    secondBatch,
    "third setScene deletes the second batch of textures",
  );
});

test("render uploads scene, star, twinkle, and bird uniforms and draws", () => {
  const { gl, state } = createFakeWebgl2();
  const config = {
    ...SKY_DEFAULTS,
    seed: 12,
    birdSeed: 34,
    l1Count: 2,
    l2Count: 1,
  };
  const renderer = createWebglRenderer({
    canvas: createFakeCanvas(gl),
    config,
  });

  assert.equal(
    renderer.render({ time: 1 }),
    null,
    "render before setScene returns null",
  );
  assert.equal(state.draws.length, 0);

  const scene = createScene({ config, cols: 32, rows: 16, cellPx: 2 });
  renderer.setScene(scene);

  const time = 2.5;
  const offset = 7.25;
  const mix = 0.25;
  const surface = renderer.render({ time, offset, mix });

  assert.equal(surface, renderer.surface);
  assert.equal(state.draws.length, 1);
  assert.equal(state.draws[0].mode, gl.TRIANGLES);
  assert.equal(state.draws[0].first, 0);
  assert.equal(state.draws[0].count, 3);
  assert.equal(state.draws[0].program, state.programs[0]);
  assert.equal(state.draws[0].vao, state.vaos[0]);

  assert.equal(state.uniforms.get("uField"), 0);
  assert.equal(state.uniforms.get("uEvolve"), 1);
  assert.equal(state.uniforms.get("uStars"), 2);
  assert.equal(state.boundTextures.get(gl.TEXTURE0), state.textures[0]);
  assert.equal(state.boundTextures.get(gl.TEXTURE1), state.textures[1]);
  assert.equal(state.boundTextures.get(gl.TEXTURE2), state.textures[2]);

  assert.deepEqual(state.uniforms.get("uFieldSize"), [
    scene.field.cols,
    scene.field.rows,
    scene.field.width,
    scene.field.height,
  ]);
  close(state.uniforms.get("uDrift"), offset, "uDrift");
  close(state.uniforms.get("uBlend"), mix, "uBlend");
  close(
    state.uniforms.get("uLift"),
    scene.field.margin + scene.offsetY,
    "uLift",
  );
  close(state.uniforms.get("uGain"), config.gain, "uGain");
  close(state.uniforms.get("uFallBase"), config.falloff / 100, "uFallBase");
  close(
    state.uniforms.get("uSkyBias"),
    (config.sky / 100 - 0.5) * 0.7,
    "uSkyBias",
  );
  close(state.uniforms.get("uDither"), config.dither / 100, "uDither");

  const expectedRamp = rampAt(mix);
  const uploadedRamp = state.uniforms.get("uRamp[0]");
  for (let i = 0; i < 3; i += 1) {
    close(uploadedRamp[i], expectedRamp[0][i] / 255, `uRamp[0][${i}]`);
  }

  const expectedThresholds = thresholds(config.tones, config.stark);
  assert.equal(
    state.uniforms.get("uThresholdCount"),
    expectedThresholds.length,
  );
  assert.equal(state.uniforms.get("uRampLevels"), config.tones - 1);
  assert.deepEqual(
    state.uniforms.get("uBayer[0]").map((v) => Math.round(v * 1e6)),
    Array.from(BAYER4, (v) => Math.round(v * 1e6)),
  );

  const starWhite = state.uniforms.get("uStarWhite");
  const starYellow = state.uniforms.get("uStarYellow");
  const starDim = state.uniforms.get("uStarDim");
  for (let i = 0; i < 3; i += 1) {
    close(starWhite[i], STAR_TINTS[1][i] / 255, `uStarWhite[${i}]`);
    close(starYellow[i], STAR_TINTS[2][i] / 255, `uStarYellow[${i}]`);
    close(starDim[i], STAR_DIM[i] / 255, `uStarDim[${i}]`);
  }
  const uploadedStarThresholds = state.uniforms.get("uStarThresholds[0]");
  close(uploadedStarThresholds[0], STAR_THRESHOLDS[0], "uStarThresholds[0]");
  close(uploadedStarThresholds[1], STAR_THRESHOLDS[1], "uStarThresholds[1]");

  const twinkle = state.uniforms.get("uTwinklePhase");
  assert.equal(twinkle.length, 3);
  for (const phase of twinkle) {
    assert.ok(phase >= 0 && phase < TAU, "twinkle phase stays in [0, TAU)");
  }

  assert.equal(
    state.uniforms.get("uBirdCount"),
    scene.birdLayer.birds.length,
    "birds upload when mix < 1",
  );
  const birdB = state.uniforms.get("uBirdB[0]");
  close(birdB[1], 1 - mix, "bird visibility matches 1 - blend");
  const birdInk = state.uniforms.get("uBirdInk");
  for (let i = 0; i < 3; i += 1) {
    close(birdInk[i], BIRD_INK[i] / 255, `uBirdInk[${i}]`);
  }

  // Dark sky hides birds.
  renderer.render({ time, offset, dark: true });
  assert.equal(state.uniforms.get("uBirdCount"), 0);
  assert.equal(state.uniforms.get("uBlend"), 1);
});

test("readFrame flips readPixels rows from bottom-up to top-down order", () => {
  const cols = 3;
  const rows = 4;
  const { gl, state } = createFakeWebgl2({
    readPixels(dst, { width, height }) {
      for (let glRow = 0; glRow < height; glRow += 1) {
        for (let x = 0; x < width; x += 1) {
          const i = (glRow * width + x) * 4;
          dst[i] = glRow;
          dst[i + 1] = x;
          dst[i + 2] = 100 + glRow;
          dst[i + 3] = 255;
        }
      }
    },
  });
  const renderer = createWebglRenderer({ canvas: createFakeCanvas(gl) });
  const scene = createScene({
    config: { ...SKY_DEFAULTS, seed: 5, birdSeed: 6 },
    cols,
    rows,
    cellPx: 2,
  });

  const surface = renderer.setScene(scene);
  const pixels = surface.readFrame();

  assert.equal(pixels, surface.pixels);
  assert.equal(state.readPixelsCalls.length, 1);
  assert.deepEqual(state.readPixelsCalls[0], {
    x: 0,
    y: 0,
    width: cols,
    height: rows,
    format: gl.RGBA,
    type: gl.UNSIGNED_BYTE,
  });

  for (let y = 0; y < rows; y += 1) {
    const expectedGlRow = rows - 1 - y;
    for (let x = 0; x < cols; x += 1) {
      const i = (y * cols + x) * 4;
      assert.deepEqual(
        [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]],
        [expectedGlRow, x, 100 + expectedGlRow, 255],
        `top-down row ${y}, col ${x} maps from GL row ${expectedGlRow}`,
      );
    }
  }
});

test("webglcontextlost pauses GPU work and webglcontextrestored rebuilds cleanly", () => {
  const { gl, state } = createFakeWebgl2({
    readPixels(dst) {
      dst.fill(42);
    },
  });
  const canvas = createFakeCanvas(gl);
  const config = { ...SKY_DEFAULTS, seed: 7, birdSeed: 8 };
  const renderer = createWebglRenderer({ canvas, config });

  const scene1 = createScene({ config, cols: 8, rows: 6, cellPx: 2 });
  renderer.setScene(scene1);
  renderer.render({ time: 0 });
  assert.equal(state.programs.length, 1);
  assert.equal(state.vaos.length, 1);
  assert.equal(state.textures.length, 3);
  assert.equal(state.deletedTextures.length, 0);
  assert.equal(state.draws.length, 1);

  let prevented = false;
  canvas.dispatch("webglcontextlost", {
    preventDefault() {
      prevented = true;
    },
  });
  assert.equal(prevented, true, "webglcontextlost calls preventDefault");

  // While lost, render, readFrame, and setScene skip GPU operations.
  assert.equal(renderer.render({ time: 1 }), renderer.surface);
  assert.equal(state.draws.length, 1, "render is a no-op while lost");
  assert.equal(
    renderer.surface.readFrame(),
    null,
    "readFrame returns null while lost",
  );
  assert.equal(state.readPixelsCalls.length, 0);

  const scene2 = createScene({ config, cols: 10, rows: 6, cellPx: 2 });
  renderer.setScene(scene2);
  assert.equal(
    state.textures.length,
    3,
    "setScene allocates no textures while lost",
  );
  assert.equal(
    state.deletedTextures.length,
    0,
    "setScene deletes no textures while lost",
  );

  // Restoring clears handles without calling deleteTexture.
  canvas.dispatch("webglcontextrestored");
  assert.equal(
    state.deletedTextures.length,
    0,
    "webglcontextrestored does not delete invalidated textures",
  );

  // First setScene after restore rebuilds program, VAO, and textures cleanly
  // with zero deleteTexture calls.
  renderer.setScene(scene2);
  assert.equal(state.programs.length, 2, "program is rebuilt after restore");
  assert.equal(state.vaos.length, 2, "VAO is rebuilt after restore");
  assert.equal(state.textures.length, 6, "textures are reallocated on restore");
  assert.equal(
    state.deletedTextures.length,
    0,
    "zero textures are deleted immediately after webglcontextrestored",
  );

  renderer.render({ time: 2 });
  assert.equal(state.draws.length, 2, "render resumes after restore");
  assert.equal(state.draws[1].program, state.programs[1]);
  assert.equal(state.draws[1].vao, state.vaos[1]);
  assert.ok(renderer.surface.readFrame() !== null, "readFrame resumes");

  // A subsequent setScene after restore deletes the 3 post-restore textures.
  const restoredBatch = state.textures.slice(3);
  renderer.setScene(scene1);
  assert.deepEqual(state.deletedTextures, restoredBatch);
});
