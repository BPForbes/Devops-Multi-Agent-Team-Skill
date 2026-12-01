/** Escapes a value for a Markdown table cell or list line: one line, no pipes. */
export const cell = value => String(value ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|')
  .trim() || '-'

/** A Markdown table of `rows` under `headers`; `_none_` for no rows. */
export function table(headers, rows) {
  if (rows.length === 0) return '_none_\n'
  const head = `| ${headers.join(' | ')} |`
  const rule = `| ${headers.map(() => '---').join(' | ')} |`
  return [head, rule, ...rows.map(row => `| ${row.map(cell).join(' | ')} |`)].join('\n') + '\n'
}
