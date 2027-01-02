/**
 * The pixelated sky: the browser entry point.
 *
 * No content depends on this file. Without JavaScript the poster image covers
 * the viewport; if this module fails to load, the CSS gradient remains. Without
 * a drawing context the layer shows the poster over that gradient, so a canvas
 * block still reads as sky.
 */

import { createSkyController } from "./sky-controller.mjs";

await createSkyController({ document, window });
