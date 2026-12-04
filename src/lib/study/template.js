// Greenland drawing template (A4 landscape, points from the top-left of the upright sheet).
// Same geometry as the title block handled in src/lib/gaDrawings.js.
// [x0, y0, x1, y1, tesseract page-segmentation mode]
export const TB_CELLS = {
  title: [606, 527.8, 835, 556.6, '6'],
  ref: [366, 529.5, 462, 538.5],
  job: [507, 529.5, 536, 538.5],
  qty: [573, 529.5, 602, 538.5],
  date: [712, 575, 767, 584],
  page: [795, 584, 835, 593],
  drawnBy: [649, 566, 711, 575],
  checkedBy: [649, 575, 711, 584],
  approvedBy: [649, 584, 711, 593],
  // rows 2..6 of the left table (filled on drawings produced by the GA tool): label | value
  row2: [272, 538.5, 602, 547.5],
  row3: [272, 547.5, 602, 557],
  row4: [272, 557, 602, 566],
  row5: [272, 566, 602, 575],
  row6: [272, 575, 602, 584],
};

/** Region of the sheet taken by the title block (ignored when looking for drawing text). */
export const TITLE_BLOCK_TOP = 526;
