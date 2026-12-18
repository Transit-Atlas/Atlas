/**
 * The browser-safe CSV reader: whole-text records with quoted fields (commas, doubled
 * quotes and newlines stay inside their field). parseCsvText trims values and headers,
 * drops a leading BOM from the first header, pads short rows with '' and drops extra
 * fields. The pipeline's Papa reader (pipeline/parseGtfs.ts) is the streaming one; this
 * carries the same dialect for the browser and the small scripts, with no library. A row
 * of empty fields on its own line is blank and skipped; the same row at the very end of
 * the text (no trailing newline) is kept, as the readers this replaced did.
 */
export function csvTextRows(text: string): string[][] {
  const rows: string[][] = [];
  let field = '', row: string[] = [], quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') quoted = false; else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some(x => x !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/** Whole-text CSV as records keyed by the header row (see the file note for the dialect). */
export function parseCsvText(text: string): Array<Record<string, string>> {
  const [head = [], ...body] = csvTextRows(text);
  const keys = head.map(k => k.replace(/^\uFEFF/, '').trim());
  return body.map(r => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}
