/**
 * Client-side navigation, as progressive enhancement.
 *
 * The sky is a fixed canvas outside the sheet. Reloading the document restarts
 * it, which reads as a flash of bare paper between pages. Swapping the page body
 * in place keeps the same canvas running, so the sky carries across internal
 * links without a repaint. Every link is a real link: without this file, or
 * when a fetch fails, the browser navigates normally.
 */

import { createNavController } from "./nav-controller.mjs";
import { createLayoutController } from "./layout-controller.mjs";

createLayoutController({ document, window });
createNavController({ document, window });
