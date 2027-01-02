/**
 * The palette strip is the theme control.
 *
 * The head's boot script has already applied a stored choice before paint, so
 * this file wires the browser environment to the theme controller, which
 * mirrors that state into the strips and handles the swap.
 */

import { createThemeController } from "./theme-controller.mjs";

createThemeController({ document, window });
