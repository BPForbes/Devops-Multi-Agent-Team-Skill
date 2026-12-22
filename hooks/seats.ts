/**
 * What the hooks need to know about seat tokens: which tool calls are the
 * server's, which seat a call names, and who may change code. The rules on the
 * board itself are the server's; these cover what it cannot see.
 */

export const DEVOPS_TOOL = /devops-multi-agent-team__/
export const SEAT_KEY_NAME = /seat-key\.json/
export const SEAT_KEY_REASON = 'the seat token signing key is never read or written by a tool'

const SEAT_ID = /^agent-[0-9a-f]{6}$/
const EDIT_JOBS = new Set(['coder', 'cleaner', 'ci', 'integrator'])
const NOTE_PATH = /(?:^|\/)(?:devops-skill|\.devops)\//

export type SeatBoard = {
  authority?: { on?: boolean }
  assignments?: Record<string, { agent?: string; job?: string; state?: string }>
}

/** The board text as JSON; an unreadable board reads as empty. */
export function seatBoard(text: unknown): SeatBoard {
  try {
    const parsed: unknown = JSON.parse(typeof text === 'string' ? text : '')
    return typeof parsed === 'object' && parsed !== null ? parsed as SeatBoard : {}
  } catch {
    return {}
  }
}

export const tokensOn = (board: SeatBoard): boolean => board.authority?.on === true

/** The seat ID a server call names for its own caller, if it names one. */
export function claimedSeat(tool: string, call: Record<string, unknown>): string | undefined {
  const named = call.as_seat ?? call.caller
    ?? (tool.endsWith('__work_accept') ? call.agent : undefined)
  return typeof named === 'string' && SEAT_ID.test(named) ? named : undefined
}

/** Notes and project settings are not code; their own rules guard them. */
export const isNotePath = (path: string): boolean => NOTE_PATH.test(path)

const holdsCodingWork = (board: SeatBoard, seat: string): boolean =>
  Object.values(board.assignments ?? {}).some(row =>
    row.agent === seat && row.state === 'accepted' && EDIT_JOBS.has(row.job ?? ''))

/** The reason the seat behind a teammate or subagent may not change code. */
export function codeEditDenial(board: SeatBoard, seat: string | undefined): string | undefined {
  if (seat === undefined) {
    return 'seat tokens are on: accept your work with work_accept before changing code'
  }
  if (holdsCodingWork(board, seat)) return undefined
  return `${seat} holds no accepted coding work, so it changes no code`
}
