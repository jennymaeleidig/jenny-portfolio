# The pure sky core is the sky's canonical reference

The sky has two renderers planned: the pure-JavaScript core in
`assets/sky-core.mjs` (after the split, its layer modules), and a WebGL2
fragment kernel that will paint the same sky on the GPU. This decision
settles, before either is written for the GPU, which of them owns the truth.

The pure core is the canonical reference. The GLSL kernel is a deliberate,
minimal duplicate of the per-frame pass only.

The plan behind this decision rests on the baseline measured in Chrome
DevTools on the built site: a full frame costs 7.0–7.1 ms of
main-thread JavaScript at the 480×270 grid (the field re-quantise is ~6.8 ms
of that), ~30 ms per frame under a 4× CPU throttle, with the scene build ~30 ms
once. A WebGL2 adapter removes that cost by uploading the CPU-built field,
evolution field and star layout once as static textures and sending only small
uniforms per frame.

The result, measured headless in Chromium (SwiftShader) at the same 480×270
grid: a GPU frame costs a median 0.0 ms and at most 0.2 ms of main-thread
time, against 4.8 ms for the CPU adapter on the same machine. The measured
numbers are a one-time record; the retired comparison harness that produced
them verified the crossing once and was then deleted, so they are history,
not a CI gate.

## Why

Cross-GPU determinism is unattainable for a fragment pass. Mobile GPUs differ
in `mediump` precision, in float-texture filtering support and in how they
evaluate transcendentals, so no shader output can be bit-compared across
devices — or against the CPU. Holding the kernel to the core's exact bits
would mean either abandoning the GPU path or keeping the CPU path a
second-class citizen.

The pure core already has dependents that cannot run a shader: the test suite
(`tests/sky.test.mjs`, `tests/fields.test.mjs`) pins the sky's behaviour, the
poster script (`scripts/sky-poster.mjs`) hashes the shipped SVGs from
`renderFrame` output, and a browser without WebGL2 needs a fallback renderer.
These consumers define the core's interface; the kernel is a new consumer,
not a replacement.

## The crossing

The kernel duplicates only the per-frame pass: sample the field, stretch the
contrast, dither, quantise to the ramp, tint the stars, stamp the bird layer. It
does not duplicate the integer hash, the value noise, the fBm build, the star
layout or the bird layer's layout, because porting a 32-bit integer hash to GLSL
would break exact cross-GPU determinism where it is load-bearing and gain
nothing. The CPU bakes the field, the evolution field and the star layout once
into static textures; the bird layer's layout stays on the CPU and sends
per-frame bird state through uniforms (`uBirdCount`, `uBirdA`, `uBirdB`).

The contract between the two is visual equivalence, not bit-match: the same
ramps, the same thresholds, the same phases and the same ordered dither, so
the shipped look survives the crossing. When the two renderers disagree, the
core wins by definition. The levers build (`SKY_LEVERS=1`) forces the CPU
adapter, so tuning reads the core's output and lands in `SKY_DEFAULTS`;
the kernel is then brought to the core, never the other way round.

The star twinkle's deadband is the one accepted semantic difference. On the
CPU it is a per-star state machine that holds a star near a level boundary;
in the kernel it is stateless per-frame sines through the dithered
thresholds, which take over the anti-chatter duty. If that is not enough,
the gains stay CPU-side in a small state texture updated per frame — allowed,
because it is an upload, not a readback.

## Consequences

- Adapter choice is made once per page load, and deliberately skews to the
  CPU adapter: a browser without WebGL2, a levers build, and a reader who
  already prefers reduced motion at load all get the CPU path. There is no
  device-class gating; a reduced-motion reader sees the same settled frame,
  and a theme switch still blends colour on the CPU path without drift.
- `SKY_DEFAULTS` and every sky test stay pinned to the pure core. The GLSL
  kernel is never a test oracle.
- Changes to the per-frame maths require touching the kernel as well as the
  core; that cost is paid knowingly, and the kernel's small scope keeps it
  a small cost.
- The levers build always tunes the CPU adapter, keeping the
  levers-to-defaults-to-tests chain on one implementation.
- Per-frame GPU work reads only static textures and uniforms: no full-buffer
  uploads, no `gl.readPixels` in the loop, and monotonic clocks are wrapped
  into small ranges on the CPU before they become uniforms.
- A future review seeing two implementations of the same maths should read
  this record before proposing to collapse them: the duplication is the
  portability strategy.

## Rejected alternatives

- **Make the GLSL kernel canonical.** The tests, the poster and the fallback
  cannot run a shader, so the core would keep existing anyway, only demoted.
- **Bit-match the kernel to the core.** Cross-GPU determinism is unattainable,
  so a comparison would pin one desktop GPU and call it the truth.
- **Port everything to the shader.** The integer hash, the field build and the
  layouts are exactly the parts where GPU floats drift; keeping them on the
  CPU preserves the determinism the poster hash and the tests rely on.
- **Ship only the CPU renderer.** The measured 7.0–7.1 ms/frame on the main
  thread becomes ~30 ms/frame under a 4× CPU throttle, most of the 24 fps
  budget on a mobile CPU, and no CPU optimisation removes it.
