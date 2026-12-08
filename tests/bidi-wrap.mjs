// CORTEX's render-time isolation pass, unchanged in behaviour: every Latin run inside a
// right-to-left string is wrapped in LRI/PDI so the bidi algorithm renders it in reading order.
const LATIN_RUN = /[A-Za-z0-9][A-Za-z0-9 .,:;\/#?&=+@%_~'\u2019\-*]*[A-Za-z0-9]|[A-Za-z0-9]/g;
const PROTO = /[A-Za-z][A-Za-z0-9+.\-]*:\/\/[A-Za-z0-9\-._~:\/?#\[\]@!$&'()*+,;=%]*/g;
const LTR_RUN = new RegExp(PROTO.source + '|' + LATIN_RUN.source, 'g');
export function wrapLtrRuns(s) {
  if (!s) return s;
  return s.replace(LTR_RUN, m => '\u2066' + m + '\u2069');
}
