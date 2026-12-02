const MARKUP = Symbol('markup')
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;' }
const CONTROLS = /[\\`[\]!#|~]/g

/** Markdown the caller built itself, which `cell` passes through unchanged. */
export const markup = text => ({ [MARKUP]: String(text) })

/**
 * A value as inert Markdown text on one line: HTML characters become entities
 * and link, image, heading, code and table characters are escaped.
 */
export function cell(value) {
  if (value?.[MARKUP] !== undefined) return value[MARKUP]
  const line = String(value ?? '').replace(/\s+/g, ' ').trim()
  return line.replace(/[&<>]/g, c => ENTITIES[c]).replace(CONTROLS, c => `\\${c}`) || '-'
}

/** A Markdown table of `rows` under `headers`; `_none_` for no rows. */
export function table(headers, rows) {
  if (rows.length === 0) return '_none_\n'
  const head = `| ${headers.join(' | ')} |`
  const rule = `| ${headers.map(() => '---').join(' | ')} |`
  return [head, rule, ...rows.map(row => `| ${row.map(cell).join(' | ')} |`)].join('\n') + '\n'
}
