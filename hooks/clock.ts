/**
 * The session clock line. The text comes from the plugin script below, which prints
 * what clock_status shows, so the hook holds no clock logic of its own.
 */
export const CLOCK_LINE_SCRIPT = 'devops-clock-line.mjs'

const MAX_LINE_CHARS = 1000
const PLAIN_LINE = /^[^\n\r<>]+$/

/** The script's printout as a session line; undefined when empty, failed or not plain text. */
export function clockPromptLine(out: string | undefined, ok: boolean): string | undefined {
  const line = out?.trim()
  if (!ok || line === undefined || line.length > MAX_LINE_CHARS) return undefined
  return PLAIN_LINE.test(line) ? line : undefined
}
