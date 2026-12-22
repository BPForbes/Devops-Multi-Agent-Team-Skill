/**
 * What the hooks need to know about seat tokens: which tool calls are the
 * server's, which seat a call proves, what Orchestration's token is and which
 * files a teammate may change. The rules on the board itself are the server's.
 */

export const DEVOPS_TOOL = /devops-multi-agent-team__/
export const SEAT_KEY_NAME = /seat-key\.json/
export const SEAT_KEY_REASON = 'the change log signing key is never read or written by a tool'

const SEAT_ID = /^agent-[0-9a-f]{6}$/
const EDIT_JOBS = new Set(['coder', 'cleaner', 'ci', 'integrator'])
const NOTE_PATH = /(?:^|\/)(?:devops-skill|\.devops)\//
/** The token Orchestration's row carries in the server's own output. */
const ORCH_TOKEN =
  /"seat":\s*"orchestration"[^{}]*?"seat_token":\s*"(eyJ[\w-]+\.[\w-]+\.[\w-]+)"/

export type SeatBoard = {
  authority?: { on?: boolean }
  assignments?: Record<string,
    { agent?: string; job?: string; state?: string; files?: string[] }>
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

type Call = Record<string, unknown>

/** The seat a server call names for its own caller, when it also carries its proof. */
export function claimedSeat(tool: string, call: Call): string | undefined {
  if (call.seat_token === undefined && call.seat_pointer === undefined) return undefined
  const named = call.caller ?? (tool.endsWith('__work_accept') ? call.agent : undefined)
  return typeof named === 'string' && SEAT_ID.test(named) ? named : undefined
}

/** Orchestration's token in a tool result or word output, if one was issued there. */
export function orchestrationToken(output: unknown): string | undefined {
  const text = typeof output === 'string' ? output : JSON.stringify(output ?? '')
  return ORCH_TOKEN.exec(text.replace(/\\+n/g, ' ').replace(/\\/g, ''))?.[1]
}

/** The main session's call with Orchestration's token, unless it brings its own proof. */
export function withOrchestration<T extends Call>(call: T, token: string | undefined): T {
  const proven = call.seat_token !== undefined || call.seat_pointer !== undefined
  return token === undefined || proven ? call : { ...call, seat_token: token }
}

/** Notes and project settings are not code; their own rules guard them. */
export const isNotePath = (path: string): boolean => NOTE_PATH.test(path)

const covers = (entry: string, file: string): boolean =>
  file === entry || file.startsWith(`${entry}/`)

/**
 * The refusal of a change to `file`, a path inside the repository, unless the
 * seat behind the loop holds accepted coding work whose files cover it.
 */
export function codeEditDenial(
  board: SeatBoard, seat: string | undefined, file: string,
): string | undefined {
  if (seat === undefined) {
    return 'seat tokens are on: accept your work with work_accept before changing code'
  }
  const rows = Object.values(board.assignments ?? {}).filter(row =>
    row.agent === seat && row.state === 'accepted' && EDIT_JOBS.has(row.job ?? ''))
  if (rows.length === 0) return `${seat} holds no accepted coding work, so it changes no code`
  const covered = rows.some(row =>
    row.files === undefined || row.files.some(entry => covers(entry, file)))
  return covered ? undefined : `${file} is outside the files of ${seat}'s work`
}
