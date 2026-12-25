// Arrow look from its data: heads at start/end, dashed, weight 1-3 (thin, normal, thick).
const ARROW_WEIGHTS = { 1: 1.25, 2: 2, 3: 3.5 };
export const ARROW_COLORS = [null, '#23221f', '#ef4444', '#f2783c', '#f6c445', '#6dd36d', '#38bdb0', '#4f7cf7', '#a26bf0', '#ec6fcf'];
export function arrowStyle(a) {
  const d = a.data || {};
  const weight = [1, 2, 3].includes(d.weight) ? d.weight : 2;
  return { start: !!d.start, end: d.end !== false, dashed: !!d.dashed, weight, width: ARROW_WEIGHTS[weight] };
}
