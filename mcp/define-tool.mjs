// S-48: a tool declares its result format next to its code. One function and
// one registry; the tools not yet moved are named in LEGACY, which only shrinks
// (see define-tool.test.mjs).
import { defineShape, OUTPUT_SHAPES } from './output-shapes.mjs'

/** The declared format of a tool that returns an object with no keys, by design. */
export const NO_RESULT = Object.freeze({})

const declared = new WeakSet()

/** A tool that names its result format in `output` (OUTPUT_SHAPES form, or NO_RESULT). */
export function defineTool(tool) {
  const { name, output, run } = tool
  if (typeof name !== 'string' || typeof run !== 'function') {
    throw new TypeError(`a tool has a name and a run function: ${name}`)
  }
  if (output === null || typeof output !== 'object') {
    throw new TypeError(`${name}: output names the result keys, or is NO_RESULT`)
  }
  declared.add(tool)
  return tool
}

/** Whether `tool` was made with defineTool. */
export const isDefined = tool => declared.has(tool)

/**
 * Checks the tool list is a registry (one tool per name) and records the format each defined
 * tool declares. Returns the list.
 */
export function buildTools(tools) {
  const seen = new Set()
  for (const tool of tools) {
    if (seen.has(tool.name)) throw new Error(`two tools are named ${tool.name}`)
    seen.add(tool.name)
    if (!isDefined(tool)) {
      if (!Object.hasOwn(OUTPUT_SHAPES, tool.name)) {
        throw new Error(`${tool.name} lists no output shape`)
      }
      continue
    }
    if (Object.hasOwn(OUTPUT_SHAPES, tool.name)) {
      throw new Error(`${tool.name} is defined and also listed in OUTPUT_SHAPES`)
    }
    defineShape(tool.name, tool.output)
  }
  return tools
}

/**
 * The tools not yet moved to defineTool, so their format is still in OUTPUT_SHAPES. Moving a tool
 * removes its name here; a name is never added (define-tool.test.mjs fails if the list grows).
 */
export const LEGACY = Object.freeze([
  'add_language', 'advice_check', 'advice_sign', 'allocation_plan', 'autopilot_allocate',
  'autopilot_draft', 'autopilot_status', 'autopilot_steer', 'blocker_advice', 'blocker_clear',
  'blocker_concern', 'blocker_consult', 'blocker_note', 'blocker_pair', 'blocker_park',
  'blocker_pass', 'blocker_raise', 'blocker_research', 'blocker_try', 'blockers_list',
  'board_create_sprint', 'board_spin_up', 'board_stories', 'board_story_criterion',
  'board_story_enter', 'board_story_import', 'board_story_issue', 'board_story_plan',
  'board_story_resource', 'boundaries_check', 'budget_suggest', 'bug_issue', 'bug_report',
  'catalog_decide', 'catalog_finalize', 'catalog_index', 'catalog_pull', 'catalog_release',
  'catalog_request', 'check_toolchain', 'cleanup_brief', 'cleanup_scan', 'client_message',
  'client_message_step', 'client_messages', 'clock_advance', 'clock_report', 'clock_status',
  'closure_show', 'comment_audit', 'config_get', 'config_set', 'deadlock_raise',
  'deadlock_scan', 'detect_project', 'dictionary_lookup', 'duty_run', 'ensure_gitignore',
  'fire_pending', 'formal_check', 'get_language', 'get_profile', 'get_service', 'ghas_plan',
  'gitdiagram_read', 'goal_close', 'goal_concern', 'goal_done', 'goal_signoff', 'goal_status',
  'goal_trail', 'goal_vision', 'handoff_send', 'idea_ba_decide', 'idea_lead_decide',
  'idea_raise', 'ideas_list', 'install_devops_team', 'lint_check', 'lint_commands',
  'list_languages', 'list_services', 'loop_advance', 'loop_report_sign', 'loop_status',
  'meeting_brief', 'meeting_hold', 'meeting_schedule', 'memory_feedback_add',
  'memory_feedback_list', 'memory_learned_list', 'memory_override_record', 'mindmap_build',
  'mindmap_note', 'mindmap_overview', 'mindmap_query', 'mindmap_status', 'mindmap_tree',
  'module_map', 'needs_attention', 'package_approve', 'package_plan', 'package_request',
  'package_result', 'package_scan', 'packages_list', 'packages_report', 'pass_retry',
  'pass_send', 'project_digest', 'project_map', 'release_version', 'retry_step', 'reuse_search',
  'rework_escalate', 'roles_balance', 'sandbox_plan', 'schedule_book', 'schedule_due',
  'schedule_forward', 'schedule_hold', 'schedule_skip', 'schedule_status', 'seat_fire',
  'seat_move', 'staffing_plan', 'staffing_report', 'status', 'story_check', 'story_graph',
  'story_guidance', 'story_link', 'story_new', 'story_parse', 'strictness_show', 'symbol_find',
  'tag_create', 'tag_history', 'tag_plan', 'tag_pr', 'team_board_open', 'team_item_add',
  'team_item_move', 'team_item_signoff', 'thread_open', 'thread_reply', 'version_check',
  'word_outcome', 'work_assign', 'work_budget', 'work_comment', 'work_decide', 'work_hours',
  'work_reassign',
])
