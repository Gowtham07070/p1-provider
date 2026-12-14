/**
 * Narrows a dropdown's choices to the ones matching what the user typed in its search box. Plain JavaScript so it can be tested with node alone;
 * components import it through option-filter.d.mts.
 */

/** Lower case, with spaces, dots and dashes removed, so "hsr", "H.S.R" and "h s r" all match "HSR Layout". */
const fold = value => String(value ?? '').toLowerCase().replace(/[\s.\-·,()]+/g, '');

/**
 * The options whose label or hint contains every word of the query. An empty query keeps every option. Options marked `always` (such as
 * "Other area") stay in the list whatever is typed, so there is always a way forward.
 */
export function filterOptions(options, query) {
  const words = String(query ?? '').trim().split(/\s+/).map(fold).filter(Boolean);
  if (!words.length) return [...options];
  return options.filter(option => {
    if (option.always) return true;
    const text = fold(`${option.label} ${option.hint ?? ''}`);
    return words.every(word => text.includes(word));
  });
}
