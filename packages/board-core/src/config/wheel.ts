/** What one notch of the wheel does. Browsers count in px, or in lines (Firefox with a mouse). */
export const WHEEL = Object.freeze({
  /** Zoom per px, as a power of e: a mouse notch (100 px) is about 28%, a trackpad pinch stays smooth. */
  zoomPerPx: 0.0025,
  /** Zoom per line: three lines a notch, about 16%. */
  zoomPerLine: 0.05,
  /** Screen px per line when panning: one line of text. */
  panPerLine: 16,
});
