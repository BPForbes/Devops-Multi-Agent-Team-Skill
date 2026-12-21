// Pure functions, no file access.
import { isAgentId, isGoalId, isItemId, isJob, isTeamId } from './devops-ids.mjs'

/**
 * The kind that lends a seat to another team (S-69): it moves a seat, never
 * an item.
 */
export const LEND_KIND = 'seat-lend'

export const HANDOFF_KINDS = Object.freeze({
  'triage': {
    from: 'qa', to: 'coder', mustDiffer: true, needsReason: true, sendBack: true,
  },
  'review-send-back': {
    from: 'reviewer', to: 'coder', mustDiffer: true, needsReason: true, sendBack: true,
  },
  'security-send-back': {
    from: 'security', to: 'coder', mustDiffer: true, needsReason: true, sendBack: true,
  },
  'research-send-back': {
    from: 'coder', to: 'researcher', mustDiffer: false, needsReason: true, sendBack: true,
  },
  'research-to-coder': {
    from: 'researcher', to: 'coder', mustDiffer: false, needsReason: false, sendBack: false,
  },
  'coder-to-review': {
    from: 'coder', to: 'reviewer', mustDiffer: true, needsReason: false, sendBack: false,
  },
  'review-to-qa': {
    from: 'reviewer', to: 'qa', mustDiffer: true, needsReason: false, sendBack: false,
  },
  'qa-to-security': {
    from: 'qa', to: 'security', mustDiffer: true, needsReason: false, sendBack: false,
  },
  'security-signoff': {
    from: 'security', to: 'ba', mustDiffer: false, needsReason: false, sendBack: false,
  },
  'ba-signoff': {
    from: 'ba', to: 'orchestrator', mustDiffer: false, needsReason: false, sendBack: false,
  },
  'ba-send-back': {
    from: 'ba', to: 'coder', mustDiffer: true, needsReason: true, sendBack: true,
  },
  'human-signoff': {
    from: 'human', to: 'orchestrator', mustDiffer: false, needsReason: false, sendBack: false,
  },
  'human-send-back': {
    from: 'human', to: 'coder', mustDiffer: false, needsReason: true, sendBack: true,
  },
  [LEND_KIND]: {
    from: 'orchestrator', to: 'ticket-lead', mustDiffer: true, needsReason: true,
    sendBack: false, movesSeat: true,
  },
})

/**
 * True for a stored hand-off that lends a seat; no item check may read it as
 * a step.
 */
export const isLend = row => row?.payload?.kind === LEND_KIND

/** Jobs that send or receive a hand-off and are not seats on the role registry. */
export const HANDOFF_JOBS = Object.freeze(['ba', 'human', 'orchestrator'])

/** Pass kinds: each carries artifacts so the next stage works on the same tree. */
export const PASS_KINDS = Object.freeze(
  Object.keys(HANDOFF_KINDS)
    .filter(kind => !HANDOFF_KINDS[kind].sendBack && !HANDOFF_KINDS[kind].movesSeat),
)

const SIGN_OFFS = Object.freeze(['clear', 'blocked'])

/** True when both teams are named and they differ: a cross-team hand-off. */
export function isCrossTeam(payload) {
  const from = payload?.from?.team
  const to = payload?.to?.team
  return Boolean(from && to && from !== to)
}

/** The rule for a kind, or undefined; inherited keys such as `constructor` are not kinds. */
function ruleFor(kind) {
  return Object.hasOwn(HANDOFF_KINDS, kind) ? HANDOFF_KINDS[kind] : undefined
}

const REVIEW_DESCRIPTION_MAX = 500
const REVIEW_PR_MAX = 4000
const REVIEW_FILES_MAX = 200
const REVIEW_PATH_MAX = 300
const REVIEW_COMMITS_MAX = 20
const REVIEW_SUBJECT_MAX = 200

/** Bounds on a review request's text and lists. */
export const REVIEW_LIMITS = Object.freeze({
  description: REVIEW_DESCRIPTION_MAX,
  pr: REVIEW_PR_MAX,
  files: REVIEW_FILES_MAX,
  path: REVIEW_PATH_MAX,
  commits: REVIEW_COMMITS_MAX,
  subject: REVIEW_SUBJECT_MAX,
})

/** Bounds on a security sign-off's review record. */
export const SECURITY_REVIEW_LIMITS = Object.freeze({ method: 80, summary: 1000 })

/** The review method a host with no review command records. */
export const NO_HOST_COMMAND = 'no host command'

/** Shared fields every payload carries, in the order the spec lists them. */
export function makeHandoff(kind, fields) {
  const rule = ruleFor(kind)
  if (rule === undefined) throw new Error(`unknown handoff kind: ${kind}`)
  const payload = {
    kind,
    item: fields.item,
    goal: fields.goal,
    signed_by: fields.signedBy,
    from: { job: rule.from, agent: fields.fromAgent, team: fields.fromTeam },
    to: {
      job: rule.to,
      agent: fields.toAgent ?? '',
      team: fields.toTeam ?? '',
    },
    reason: fields.reason ?? '',
    blame: fields.blame ?? null,
    created: fields.created,
  }
  if (kind === 'security-signoff') payload.result = fields.result
  if (fields.tree !== undefined) payload.tree = fields.tree
  if (fields.artifacts !== undefined) payload.artifacts = fields.artifacts
  if (fields.criterion !== undefined) payload.criterion = fields.criterion
  if (fields.review !== undefined) payload.review = fields.review
  if (fields.securityReview !== undefined) payload.security_review = fields.securityReview
  if (fields.lend !== undefined) payload.lend = fields.lend
  return payload
}

const ARTIFACT_BRANCH = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/
const ARTIFACT_SHA = /^[0-9a-f]{40}$/

/** A pass names the branch, commit and tree the next stage works on. */
export function artifactsOf(value) {
  return value !== null && typeof value === 'object'
    && ARTIFACT_BRANCH.test(value.branch ?? '')
    && ARTIFACT_SHA.test(value.commit ?? '')
    && ARTIFACT_SHA.test(value.tree ?? '')
    && Array.isArray(value.files)
}

function artifactsErrors(payload) {
  if (!PASS_KINDS.includes(payload.kind)) return []
  if (artifactsOf(payload.artifacts)) return []
  return ['a pass carries artifacts: {branch, commit, tree, files}']
}

function criterionErrors(payload) {
  if (payload.kind !== 'triage') return []
  const named = typeof payload.criterion === 'string' && payload.criterion.trim() !== ''
  const inReason = typeof payload.reason === 'string' && payload.criterion
    && payload.reason.includes(String(payload.criterion).trim())
  if (named && inReason) return []
  return ['a QA send-back names the failed criterion']
}

/** True for a job that may appear on a hand-off: a registry job, or ba / human / orchestrator. */
export function isHandoffJob(value) {
  return isJob(value) || HANDOFF_JOBS.includes(value)
}

/**
 * `client` signs a human hand-off and `orchestration` a lend; any other
 * sender is a seat hash.
 */
export function isHandoffAgent(value, job) {
  if (job === 'human') return value === 'client'
  if (job === 'orchestrator') return value === 'orchestration'
  return isAgentId(value)
}

const UTC_STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/

/** True for an ISO UTC timestamp, such as 2026-11-23T10:00:00Z. */
function isTimestamp(value) {
  return typeof value === 'string' && UTC_STAMP.test(value) && !Number.isNaN(Date.parse(value))
}

function timestampErrors(payload) {
  return isTimestamp(payload.created) ? [] : ['created must be a UTC timestamp, ending in Z']
}

/** A judging hand-off names a receiving team. */
function judgeTeamErrors(payload, rule, allowSameTeam) {
  if (!rule.mustDiffer) return []
  if (!isTeamId(payload.to?.team)) return ['a judging hand-off must name the receiving team']
  if (!allowSameTeam && payload.to.team === payload.from?.team) {
    return ['the receiving team must differ from the sending team']
  }
  return []
}

export function isBlame(value) {
  return value !== null && typeof value === 'object'
    && isAgentId(value.agent) && isTeamId(value.team)
}

function isEmptyOr(value, check) {
  return value === '' || check(value)
}

const TREE_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

const isText = (value, max) => typeof value === 'string' && value.trim() !== ''
  && value.length <= max
const SHA_ID = /^[0-9a-f]{40}$/

/** The review request's fields: what the judge needs to decide on the item without rescanning. */
function reviewErrors(review) {
  const { files, commits } = review ?? {}
  const errors = []
  if (!isText(review?.description, REVIEW_LIMITS.description)) {
    errors.push(`review.description is text up to ${REVIEW_LIMITS.description} characters`)
  }
  if (!isText(review?.pr_description, REVIEW_LIMITS.pr)) {
    errors.push(`review.pr_description is text up to ${REVIEW_LIMITS.pr} characters`)
  }
  const pathsOk = Array.isArray(files) && files.length > 0 && files.length <= REVIEW_LIMITS.files
    && files.every(path => isText(path, REVIEW_LIMITS.path))
  if (!pathsOk) errors.push(`review.files lists 1 to ${REVIEW_LIMITS.files} changed paths`)
  const commitsOk = Array.isArray(commits) && commits.length > 0
    && commits.length <= REVIEW_LIMITS.commits
    && commits.every(c => SHA_ID.test(c?.sha) && isText(c.subject, REVIEW_LIMITS.subject))
  if (!commitsOk) {
    errors.push(`review.commits lists 1 to ${REVIEW_LIMITS.commits} {sha, subject} commits`)
  }
  return errors
}

/**
 * The method error for the calling host's review command: undefined when the
 * host is unknown, '' when the host has none.
 */
function methodErrors(method, reviewCommand) {
  if (!isText(method, SECURITY_REVIEW_LIMITS.method)) {
    return ['security_review.method names the host command or the method used']
  }
  if (reviewCommand === undefined) return []
  const want = reviewCommand === '' ? NO_HOST_COMMAND : reviewCommand
  return method === want ? [] : [`security_review.method on this host is exactly ${want}`]
}

/** A sign-off, clear or blocked, names the review that produced it: the command, date, item and findings. */
function securityReviewErrors(payload, reviewCommand) {
  const record = payload.security_review
  if (record === null || typeof record !== 'object') {
    return ['a security sign-off carries security_review: {method, date, item, summary}']
  }
  const errors = [...methodErrors(record.method, reviewCommand)]
  if (!isTimestamp(record.date)) errors.push('security_review.date is a UTC timestamp')
  if (record.item !== payload.item) errors.push('security_review.item is the reviewed item hash')
  if (!isText(record.summary, SECURITY_REVIEW_LIMITS.summary)) {
    const max = SECURITY_REVIEW_LIMITS.summary
    errors.push(`security_review.summary is text up to ${max} characters`)
  }
  return errors
}

const WORK_ID = /^work-[0-9a-f]{6}$/

/**
 * A lend names the seat, its own role, the job it takes and its work row; no
 * other kind does.
 */
function lendErrors({ kind, lend }) {
  if (kind !== LEND_KIND) return lend === undefined ? [] : ['only a seat-lend carries lend']
  const ok = isAgentId(lend?.seat) && isJob(lend.role) && isJob(lend.job)
    && WORK_ID.test(lend.work ?? '')
  return ok ? [] : ['a seat-lend carries lend: {seat, role, job, work}']
}

function extraErrors(payload, rule) {
  const present = payload.blame !== null && payload.blame !== undefined
  if (rule.sendBack && !isBlame(payload.blame)) {
    return ['a send-back needs a blame tag: {agent, team} of the author of the work']
  }
  if (!rule.sendBack && present) return ['only a send-back carries a blame tag']
  if (present && !isBlame(payload.blame)) {
    return ['blame must be {agent, team} with an agent hash and a team hash']
  }
  if (payload.tree !== undefined && !TREE_ID.test(payload.tree)) {
    return ['tree must be a full git tree id (40 or 64 hex digits)']
  }
  if (payload.kind === 'security-signoff' && !SIGN_OFFS.includes(payload.result)) {
    return ['result must be clear or blocked']
  }
  const artifacts = artifactsErrors(payload)
  if (artifacts.length > 0) return artifacts
  return criterionErrors(payload)
}

/** Validates a payload; `reviewCommand` is the calling host's (hostReviewCommand). */
export function validateHandoff(payload, { allowSameTeam = false, reviewCommand } = {}) {
  const errors = []
  const rule = ruleFor(payload?.kind)
  if (rule === undefined) return { ok: false, errors: ['kind is not a handoff kind'] }
  if (!isItemId(payload.item)) errors.push('item must be an item hash')
  if (!isGoalId(payload.goal)) errors.push('goal must be a goal hash')
  if (!isHandoffAgent(payload.signed_by, payload.from?.job)) {
    errors.push('signed_by must be an agent hash')
  }
  if (payload.from?.job !== rule.from) errors.push(`from.job must be ${rule.from}`)
  if (!isHandoffAgent(payload.from?.agent, payload.from?.job)) {
    errors.push(payload.from?.job === 'human'
      ? 'from.agent must be client: agents never give the human push-ok'
      : 'from.agent must be an agent hash')
  }
  if (!isTeamId(payload.from?.team)) errors.push('from.team must be a team hash')
  if (payload.signed_by !== payload.from?.agent) {
    errors.push('signed_by must be the sending agent')
  }
  if (payload.to?.job !== rule.to) errors.push(`to.job must be ${rule.to}`)
  if (!isEmptyOr(payload.to?.agent, isAgentId)) {
    errors.push('to.agent must be an agent hash or empty')
  }
  if (!isEmptyOr(payload.to?.team, isTeamId)) errors.push('to.team must be a team hash or empty')
  if (rule.needsReason && String(payload.reason ?? '').trim() === '') {
    errors.push('reason is required: say in one line why it was resent')
  }
  if (isCrossTeam(payload) && String(payload.reason ?? '').trim() === '') {
    errors.push('a cross-team hand-off needs a reason')
  }
  errors.push(...judgeTeamErrors(payload, rule, allowSameTeam))
  errors.push(...timestampErrors(payload))
  errors.push(...extraErrors(payload, rule))
  errors.push(...lendErrors(payload))
  if (payload.kind === 'coder-to-review') errors.push(...reviewErrors(payload.review))
  if (payload.kind === 'security-signoff') {
    errors.push(...securityReviewErrors(payload, reviewCommand))
  }
  if (!isHandoffJob(payload.from?.job)) errors.push('from.job is not a known job')
  return { ok: errors.length === 0, errors }
}

const ACK_ROLES = new Set([
  'researcher', 'coder', 'reviewer', 'qa', 'security', 'manager',
])

/** Role stamped on a hand-off ack: the given role, else the receiving job. */
function ackRole(role, job) {
  if (ACK_ROLES.has(role)) return role
  if (job === 'ticket-lead') return 'manager'
  return ACK_ROLES.has(job) ? job : 'coder'
}

/** The receiver's ack envelope: `in_reply_to` is the hand-off id. */
export function makeHandoffAck({ id, agent, team, role, job, tick, handoffId }) {
  const from = { agent, role: ackRole(role, job) }
  if (isTeamId(team)) from.team = team
  return {
    v: 1, kind: 'handoff.ack', id, sent_tick: tick ?? 0,
    from, in_reply_to: handoffId, body: { handoff: handoffId },
  }
}
