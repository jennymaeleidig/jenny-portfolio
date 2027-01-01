// The WebGL2 adapter's creation seam, exercised without a GL context: when
// there is no context to be had, the page falls back to the CPU adapter.
import { test } from "node:test";
import assert from "node:assert/strict";

import { SKY_DEFAULTS, createScene } from "../assets/sky-core.mjs";
import { createWebglRenderer } from "../assets/sky-webgl.mjs";

function canvasReturning(value) {
  const calls = [];
  const listeners = new Map();
  return {
    calls,
    listeners,
    width: 0,
    height: 0,
    style: { width: "", height: "" },
    getContext(kind, attributes) {
      calls.push([kind, attributes]);
      return value;
    },
    addEventListener(type, listener) {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    },
    dispatch(type, event = { preventDefault() {} }) {
      for (const listener of listeners.get(type) ?? []) listener(event);
    },
    getBoundingClientRect() {
      return {
        width: 100,
        height: 100,
        top: 0,
        left: 0,
        bottom: 100,
        right: 100,
      };
    },
  };
}

function createMockGl() {
  let nextTextureId = 1;
  const createdTextures = [];
  const deletedTextures = [];
  const liveTextures = new Set();
  const texStorageCalls = [];
  let viewportCalls = 0;

  return {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    TEXTURE_2D: 0x0de1,
    TEXTURE0: 0x84c0,
    TEXTURE1: 0x84c1,
    TEXTURE2: 0x84c2,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    NEAREST: 0x2600,
    REPEAT: 0x2901,
    CLAMP_TO_EDGE: 0x812f,
    UNPACK_ALIGNMENT: 0x0cf5,
    RG8: 0x822b,
    RG: 0x8227,
    RGBA8: 0x8058,
    RGBA: 0x1908,
    UNSIGNED_BYTE: 0x1401,
    TRIANGLES: 0x0004,

    createdTextures,
    deletedTextures,
    liveTextures,
    texStorageCalls,
    get viewportCalls() {
      return viewportCalls;
    },

    createShader: () => ({}),
    shaderSource() {},
    compileShader() {},
    getShaderParameter: () => true,
    getShaderInfoLog: () => "",
    deleteShader() {},
    createProgram: () => ({}),
    attachShader() {},
    linkProgram() {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => "",
    deleteProgram() {},
    createVertexArray: () => ({}),
    bindVertexArray() {},
    getUniformLocation: (_program, name) => ({ name }),
    useProgram() {},
    uniform1i() {},
    uniform1f() {},
    uniform1fv() {},
    uniform3f() {},
    uniform3fv() {},
    uniform4i() {},
    uniform4fv() {},
    activeTexture() {},
    bindTexture() {},
    texStorage2D(_target, _levels, format, width, height) {
      texStorageCalls.push({ format, width, height });
    },
    texParameteri() {},
    pixelStorei() {},
    texSubImage2D() {},
    viewport() {
      viewportCalls += 1;
    },
    drawArrays() {},
    createTexture() {
      const handle = { id: nextTextureId++ };
      createdTextures.push(handle);
      liveTextures.add(handle);
      return handle;
    },
    deleteTexture(handle) {
      deletedTextures.push(handle);
      liveTextures.delete(handle);
    },
    readPixels(_x, _y, cols, rows, _format, _type, target) {
      for (let y = 0; y < rows; y += 1) {
        for (let x = 0; x < cols; x += 1) {
          const offset = (y * cols + x) * 4;
          target[offset] = x & 255;
          target[offset + 1] = y & 255;
          target[offset + 2] = 128;
          target[offset + 3] = 255;
        }
      }
    },
  };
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

test("setScene deletes previous WebGL2 textures so repeated calls leak zero textures", () => {
  const gl = createMockGl();
  const canvas = canvasReturning(gl);
  const renderer = createWebglRenderer({ canvas, config: SKY_DEFAULTS });
  assert.ok(renderer);

  const calls = 5;
  for (let i = 0; i < calls; i += 1) {
    const scene = createScene({
      config: SKY_DEFAULTS,
      cols: 16 + i,
      rows: 10 + i,
      cellPx: 2,
      pannable: false,
    });
    renderer.setScene(scene);
    assert.equal(
      gl.deletedTextures.length,
      i * 3,
      `call ${i + 1} deletes 3 prior textures`,
    );
    assert.equal(
      gl.liveTextures.size,
      3,
      `call ${i + 1} leaves exactly 3 live textures (0 leaked)`,
    );
  }
  assert.equal(gl.createdTextures.length, calls * 3);
});

test("setScene allocates surface.pixels lazily on first pixels or readFrame access", () => {
  const gl = createMockGl();
  const canvas = canvasReturning(gl);
  const renderer = createWebglRenderer({ canvas, config: SKY_DEFAULTS });
  assert.ok(renderer);

  const scene = createScene({
    config: SKY_DEFAULTS,
    cols: 8,
    rows: 6,
    cellPx: 2,
    pannable: false,
  });

  const OriginalUint8ClampedArray = globalThis.Uint8ClampedArray;
  let allocations = 0;
  globalThis.Uint8ClampedArray = new Proxy(OriginalUint8ClampedArray, {
    construct(target, args, newTarget) {
      allocations += 1;
      return Reflect.construct(target, args, newTarget);
    },
  });

  try {
    const surface = renderer.setScene(scene);
    renderer.render({ time: 0, offset: 0 });
    assert.equal(
      allocations,
      0,
      "setScene and render allocate no Uint8ClampedArray",
    );

    const firstPixels = surface.pixels;
    assert.equal(allocations, 1, "first surface.pixels access allocates once");
    assert.equal(firstPixels.length, 8 * 6 * 4);
    assert.equal(
      surface.pixels,
      firstPixels,
      "subsequent accesses reuse the same buffer",
    );
    assert.equal(allocations, 1);

    // A new grid size creates a fresh lazy surface, allocated by readFrame().
    const nextScene = createScene({
      config: SKY_DEFAULTS,
      cols: 4,
      rows: 3,
      cellPx: 2,
      pannable: false,
    });
    const nextSurface = renderer.setScene(nextScene);
    assert.equal(
      allocations,
      1,
      "reallocating the surface still defers Uint8ClampedArray",
    );

    const frame = nextSurface.readFrame();
    assert.equal(allocations, 2, "readFrame allocates the lazy buffer");
    assert.equal(frame, nextSurface.pixels);
    // Row 0 in top-down output comes from row (rows - 1) = 2 in GL readPixels.
    assert.equal(frame[0], 0);
    assert.equal(frame[1], 2);
    assert.equal(frame[2], 128);
    assert.equal(frame[3], 255);
  } finally {
    globalThis.Uint8ClampedArray = OriginalUint8ClampedArray;
  }
});

test("sky.js guards no-op resizes, bakes production offset, and forces rebuild on context restore", async () => {
  const saved = {
    window: globalThis.window,
    document: globalThis.document,
    performance: globalThis.performance,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    skyLevers: globalThis.skyLevers,
  };

  try {
    const gl = createMockGl();
    const canvas = canvasReturning(gl);
    const skyEl = { classList: { add() {} } };
    const windowListeners = new Map();
    const timers = [];

    globalThis.window = /** @type {any} */ ({
      innerWidth: 320,
      innerHeight: 200,
      devicePixelRatio: 1,
      matchMedia: () => ({
        matches: false,
        addEventListener() {},
      }),
      addEventListener(type, fn) {
        const list = windowListeners.get(type) ?? [];
        list.push(fn);
        windowListeners.set(type, list);
      },
      setTimeout(fn) {
        timers.push(fn);
        return timers.length;
      },
    });
    globalThis.document = /** @type {any} */ ({
      hidden: false,
      documentElement: { dataset: { theme: "light" } },
      body: { hasAttribute: () => false },
      querySelector(selector) {
        if (selector === ".sky") return skyEl;
        if (selector === ".sky-canvas") return canvas;
        return null;
      },
      addEventListener() {},
    });
    globalThis.requestAnimationFrame = () => 1;
    globalThis.cancelAnimationFrame = () => {};

    await import("../assets/sky.js?test=resize-guard-prod");

    // Initial load created 3 textures and used pannable: false (height === rows = 100).
    assert.equal(gl.createdTextures.length, 3);
    assert.equal(gl.deletedTextures.length, 0);
    assert.equal(
      gl.texStorageCalls[0].height,
      100,
      "production load bakes offsetY with margin 0",
    );

    const viewportsAfterLoad = gl.viewportCalls;

    // Firing resize with unchanged cols, rows, cellPx is a no-op.
    for (const fn of windowListeners.get("resize") ?? []) fn();
    while (timers.length) timers.shift()();
    assert.equal(
      gl.createdTextures.length,
      3,
      "no-op resize does not rebuild or upload textures",
    );
    assert.equal(gl.deletedTextures.length, 0);
    assert.equal(gl.viewportCalls, viewportsAfterLoad);

    // Changing dimensions triggers a real rebuild and releases prior textures.
    globalThis.window.innerWidth = 400;
    for (const fn of windowListeners.get("resize") ?? []) fn();
    while (timers.length) timers.shift()();
    assert.equal(gl.createdTextures.length, 6);
    assert.equal(gl.deletedTextures.length, 3);
    assert.equal(gl.liveTextures.size, 3);

    // WebGL context loss + restore with unchanged dimensions forces rebuild.
    canvas.dispatch("webglcontextlost");
    canvas.dispatch("webglcontextrestored");
    assert.equal(
      gl.createdTextures.length,
      9,
      "webglcontextrestored forces texture re-upload even with unchanged layout",
    );
  } finally {
    globalThis.window = saved.window;
    globalThis.document = saved.document;
    globalThis.performance = saved.performance;
    globalThis.requestAnimationFrame = saved.requestAnimationFrame;
    globalThis.cancelAnimationFrame = saved.cancelAnimationFrame;
    if (saved.skyLevers === undefined) delete globalThis.skyLevers;
    else globalThis.skyLevers = saved.skyLevers;
  }
});

test("sky.js forces rebuild from skyLevers.rebuild even when layout is unchanged", async () => {
  const saved = {
    window: globalThis.window,
    document: globalThis.document,
    performance: globalThis.performance,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    skyLevers: globalThis.skyLevers,
  };

  try {
    let putImageDataCalls = 0;
    const context2d = {
      createImageData(cols, rows) {
        return { data: new Uint8ClampedArray(cols * rows * 4) };
      },
      putImageData() {
        putImageDataCalls += 1;
      },
    };
    const canvas = canvasReturning(context2d);
    const skyEl = { classList: { add() {} } };

    globalThis.window = /** @type {any} */ ({
      innerWidth: 160,
      innerHeight: 100,
      devicePixelRatio: 1,
      matchMedia: () => ({
        matches: false,
        addEventListener() {},
      }),
      addEventListener() {},
      setTimeout: () => 1,
    });
    globalThis.document = /** @type {any} */ ({
      hidden: false,
      documentElement: { dataset: { theme: "light" } },
      body: { hasAttribute: (name) => name === "data-sky-levers" },
      querySelector(selector) {
        if (selector === ".sky") return skyEl;
        if (selector === ".sky-canvas") return canvas;
        return null;
      },
      addEventListener() {},
    });
    globalThis.requestAnimationFrame = () => 1;
    globalThis.cancelAnimationFrame = () => {};

    await import("../assets/sky.js?test=resize-guard-levers");
    assert.ok(globalThis.skyLevers, "skyLevers controller is published");
    assert.equal(putImageDataCalls, 1, "initial load paints once");

    // Calling skyLevers.rebuild() with unchanged layout forces a rebuild + paint.
    globalThis.skyLevers.rebuild();
    assert.equal(
      putImageDataCalls,
      2,
      "skyLevers.rebuild() bypasses the no-op resize guard",
    );
  } finally {
    globalThis.window = saved.window;
    globalThis.document = saved.document;
    globalThis.performance = saved.performance;
    globalThis.requestAnimationFrame = saved.requestAnimationFrame;
    globalThis.cancelAnimationFrame = saved.cancelAnimationFrame;
    if (saved.skyLevers === undefined) delete globalThis.skyLevers;
    else globalThis.skyLevers = saved.skyLevers;
  }
});
