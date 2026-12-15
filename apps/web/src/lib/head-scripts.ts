/**
 * Inline <head> script that applies saved display choices before the page paints. It lives in a
 * plain module (not a "use client" one) so the server layout gets the string, not a client reference.
 */

/** localStorage key for the corner style (CornersToggle). */
export const CORNERS_KEY = "corners";

/** Rounded corners never flash square. */
export const HEAD_SCRIPT = `try{if(localStorage.getItem("${CORNERS_KEY}")==="rounded")document.documentElement.dataset.corners="rounded"}catch(e){}`;
