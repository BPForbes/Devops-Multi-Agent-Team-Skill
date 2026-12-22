// S-09: log, then attend. While a meeting that takes the calling seat is
// due, the tools that record new work are refused. One table, default-deny:
// a write tool missing from it is refused too, and a test holds every write
// tool of the server to one of the two lists.

/** Tools that record new work: refused while a meeting is due. */
export const GATE_REFUSE = Object.freeze(['work_accept', 'work_hours', 'clock_report'])

/** The board, idea, client message and staffing tools. */
export const BOARD_WORD_TOOLS = Object.freeze([
  'board_story_enter', 'board_story_import', 'board_story_plan', 'board_story_issue',
  'board_story_resource', 'board_story_criterion',
  'idea_raise', 'idea_lead_decide', 'idea_ba_decide', 'client_message', 'client_message_step',
  'staffing_plan',
])

/**
 * Write tools that stay open while a meeting is due: holding or waiving the
 * meeting, the clock itself, and finishing or judging work already done (the
 * review and retro wait for every goal, so refusing these would deadlock day
 * 10 until a waiver), plus setup and repository tools that record no work.
 */
export const GATE_ALLOW = Object.freeze([
  // Issuing tokens and opening pointers records no work.
  'seat_token_issue', 'seat_pointer_issue', 'pointer_open', 'pointer_close',
  // The meeting and the clock.
  'meeting_hold', 'meeting_schedule', 'clock_advance', 'schedule_skip', 'schedule_forward',
  'schedule_book', 'schedule_hold',
  // Finishing and judging work already taken.
  'work_complete', 'work_decide', 'work_comment', 'work_assign', 'work_budget', 'work_estimate',
  'work_reassign',
  'goal_merge', 'goal_scan', 'goal_done', 'goal_raise', 'goal_signoff', 'goal_vision',
  'goal_concern', 'goal_close',
  'handoff_send', 'handoff_route', 'handoff_lead_decide', 'handoff_ack', 'handoff_close',
  'thread_open', 'thread_reply', 'thread_resolve', 'thread_mark_read',
  'report_prepare', 'report_new_approach', 'report_forward',
  'bug_report', 'bug_issue', 'bug_filed',
  'deadlock_raise', 'deadlock_resolve', 'deadlock_forward',
  'rework_escalate',
  // Blockers are raised at the daily; a package request records no work.
  'blocker_note', 'blocker_clear', 'blocker_raise', 'blocker_research', 'blocker_try',
  'blocker_pair', 'blocker_pass', 'blocker_consult', 'blocker_advice',
  'blocker_concern', 'blocker_park', 'retry_step',
  'pass_send', 'pass_retry', 'package_plan', 'advice_sign', 'advice_check',
  'package_request', 'package_scan', 'package_approve', 'package_result',
  // The board, the loop and the seats.
  'board_create_sprint', 'board_add_goal', 'board_move_goal', 'board_spin_up',
  'board_allow_same_team', 'team_board_open', 'team_item_add', 'team_item_move',
  'team_item_signoff', 'autopilot_draft', 'autopilot_steer', 'autopilot_allocate',
  'loop_report_sign', 'loop_advance', 'duty_run', 'seat_move', 'seat_fire', 'fire_pending',
  'catalog_release', 'catalog_pull', 'catalog_request', 'catalog_finalize', 'catalog_decide',
  // Setup, repository maps and release tools.
  'install_devops_team', 'ensure_gitignore', 'add_language', 'config_set',
  'memory_feedback_add', 'memory_override_record',
  'mindmap_build', 'mindmap_note', 'project_map', 'project_digest', 'symbol_find',
  'tag_history', 'tag_create', 'tag_pr', 'release_version', 'version_check', 'cleanup_scan',
  'story_new', 'story_link', 'story_guidance', 'ghas_plan',
  ...BOARD_WORD_TOOLS,
])

/**
 * S-23: the tools that show a seat is not idle. Logging or finishing work,
 * asking and answering (threads) and circling back (hand-offs) each renew the
 * seat's activity mark on the clock. A bound seat also renews it with any
 * write tool of the server and any tool call in its session (the PostToolUse
 * hook's `alive`); the stop hook (devops-effort.mjs, markThinking) renews it
 * when a seat's turn ends.
 */
export const ACTIVITY_TOOLS = Object.freeze([
  'work_accept', 'work_hours', 'work_complete', 'work_comment',
  'thread_open', 'thread_reply', 'thread_resolve',
  'handoff_send', 'handoff_route', 'handoff_ack',
  'goal_raise', 'deadlock_raise', 'bug_report',
])
const ACTIVE = new Set(ACTIVITY_TOOLS)

/** The /devops words that count as activity, for a seat that types them. */
export const ACTIVITY_WORDS = Object.freeze([
  'hours', 'comment', 'deadlock-raise', 'blocker-raise', 'pass-send',
])

/** True when a call of `tool` counts as activity of the calling seat. */
export const isActivity = tool => ACTIVE.has(tool.name)

/** The /devops words that record work: the same gate on the word path. */
export const GATE_REFUSE_WORDS = Object.freeze(['hours', 'clock-report'])

const REFUSED = new Set(GATE_REFUSE)
const ALLOWED = new Set(GATE_ALLOW)

/**
 * True when `tool` must wait for a due meeting: a tool that records work, or
 * any write tool the table does not name (default-deny). Read-only tools
 * record nothing and always pass.
 */
export function waitsForMeeting(tool) {
  if (REFUSED.has(tool.name)) return true
  if (tool.annotations?.readOnlyHint === true) return false
  return !ALLOWED.has(tool.name)
}
