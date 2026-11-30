/**
 * Text a seat or the repo wrote, fenced as untrusted data before it enters a
 * prompt. The same rules as scripts/devops-untrusted.mjs (a test pins that
 * both print the same text on shared fixtures); a hooks module cannot import
 * that file, so the rules are written once more here.
 */

/** The longest text one fenced block carries; the rest is cut and marked. */
export const MAX_UNTRUSTED_CHARS = 4000
const CUT_MARK = '[cut]'
const SOURCE_CHARS = /[^a-z0-9._-]/gi
const MAX_LABEL = 64

const ANSI = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[@-Z\\-_])/g
const CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g
const INVISIBLES = /[​-‏‪-‮⁠-⁤⁦-⁯﻿­]/g
const CLOSING_FENCE = /<\s*\/\s*untrusted/gi

/** The text without escapes, control characters or invisible direction marks. */
export function plainText(text: unknown): string {
  return String(text ?? '').replace(ANSI, '').replace(CONTROLS, '').replace(INVISIBLES, '')
}

/** The text cleaned, cut to `max` characters and with the closing fence broken. */
export function cleanUntrusted(text: unknown, max: number = MAX_UNTRUSTED_CHARS): string {
  const clean = plainText(text).replace(CLOSING_FENCE, '<\\/untrusted')
  return clean.length > max ? `${clean.slice(0, max)}${CUT_MARK}` : clean
}

const label = (value: unknown): string =>
  plainText(value).replace(SOURCE_CHARS, '_').slice(0, MAX_LABEL)

/** The text as a fenced block marked untrusted, naming its source and, when known, its writer. */
export function untrusted(
  text: unknown, options: { source?: string; seat?: string; max?: number } = {},
): string {
  const { source = 'text', seat, max } = options
  const who = seat === undefined ? '' : ` seat="${label(seat)}"`
  return `<untrusted source="${label(source)}"${who}>\n${cleanUntrusted(text, max)}\n</untrusted>`
}
