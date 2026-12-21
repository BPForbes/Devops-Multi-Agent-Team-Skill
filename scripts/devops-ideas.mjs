// A better idea is signed off before anyone changes course (S-26): the team
// lead, then the BA, then the client through the BA. Pure rules.
import { mintId, need } from './devops-board.mjs'
import { isGoalId } from './devops-ids.mjs'
import { checkRange } from './math-engine/index.mjs'
import { addVisionNote, latestVision } from './devops-vision.mjs'

const LEAD_DECISIONS = Object.freeze(['forward', 'decline'])
const BA_DECISIONS = Object.freeze(['approve', 'decline', 'ask-client'])
const YES = /^(yes|approve|approved|ok)\b/i
const NO = /^(no|decline|declined|deny|denied)\b/i

const filled = text => typeof text === 'string' && text.trim() !== ''
const ideasOf = board => board.ideas ?? {}

/**
 * A seat raises a better idea on a goal. Nothing on the goal changes: the
 * approved objective goes on while the idea is weighed.
 */
export function raiseIdea(board, { goal, by, text, estimate, at, mint }) {
  need(isGoalId(goal) && board.goals?.[goal] !== undefined, `goal is not on the board: ${goal}`)
  need(filled(text), 'an idea says what would change and why')
  if (estimate !== undefined) checkRange(estimate)
  const next = structuredClone(board)
  next.ideas = { ...ideasOf(next) }
  const id = mintId('idea', next.ideas, mint)
  next.ideas[id] = {
    id, goal, by, text: text.trim(), state: 'with_lead', raised: at,
    history: [{ at, event: 'raised', by }], ...(estimate === undefined ? {} : { estimate }),
  }
  return { id, board: next }
}

function step(board, id, { from, to, event, by, at, ...extra }) {
  const record = ideasOf(board)[id]
  need(record !== undefined, `unknown idea: ${id}`)
  need(record.state === from, `idea ${id} is ${record.state}, not ${from}`)
  const next = structuredClone(board)
  Object.assign(next.ideas[id], { state: to, ...extra })
  next.ideas[id].history.push({ at, event, by })
  return next
}

/** The team lead forwards the idea to the BA, or declines it with a reason. */
export function leadDecides(board, { id, by, decision, note = '', at }) {
  need(LEAD_DECISIONS.includes(decision), `the lead decides: ${LEAD_DECISIONS.join(' or ')}`)
  need(decision === 'forward' || filled(note), 'declining an idea needs a reason')
  const to = decision === 'forward' ? 'with_ba' : 'declined'
  const lead = { by, decision, note: note.trim(), at }
  return step(board, id, { from: 'with_lead', to, event: `lead_${decision}`, by, at, lead })
}

/** What the BA reads before deciding: the idea, the goal's vision notes and the BA's documents. */
export function ideaBrief(board, id) {
  const record = ideasOf(board)[id]
  need(record !== undefined, `unknown idea: ${id}`)
  const goal = board.goals[record.goal]
  const documents = Object.values(board.documents ?? {})
    .map(({ id: doc, kind, title }) => ({ id: doc, kind, title }))
  return { idea: record, vision: goal.vision ?? [], latest: latestVision(goal) ?? null, documents }
}

const approvedText = record => `Approved change (${record.id}): ${record.text}`

/**
 * The BA decides after checking its records and the product vision: `basis`
 * says what in them the decision rests on. An approval updates the vision.
 * With `ask-client` the client is asked, and answers through the BA.
 */
export function analystDecides(board, { id, by, decision, basis, question, at }) {
  need(BA_DECISIONS.includes(decision), `the BA decides: ${BA_DECISIONS.join(', ')}`)
  need(filled(basis), 'the BA says what in its records and the vision the decision rests on')
  need(decision !== 'ask-client' || filled(question), 'asking the client needs the question')
  const ba = { by, decision, basis: basis.trim(), at }
  const to = { approve: 'approved', decline: 'declined', 'ask-client': 'with_client' }[decision]
  const asked = decision === 'ask-client' ? { question: question.trim() } : {}
  const event = `ba_${decision}`
  const next = step(board, id, { from: 'with_ba', to, event, by, at, ba, ...asked })
  if (decision !== 'approve') return next
  const record = next.ideas[id]
  const text = approvedText(record)
  return addVisionNote(next, { goal: record.goal, text, source: 'ba', by, at })
}

/**
 * The client's answer to the BA's question, starting with yes or no. A yes
 * becomes the client's vision note on the goal.
 */
export function clientAnswersIdea(board, { id, answer, at }) {
  need(filled(answer), 'the answer is the client\'s words')
  const yes = YES.test(answer.trim())
  need(yes || NO.test(answer.trim()), 'answer an idea with yes or no, then any note')
  const client = { answer: answer.trim(), at }
  const to = yes ? 'approved' : 'declined'
  const event = yes ? 'client_yes' : 'client_no'
  const next = step(board, id, { from: 'with_client', to, event, by: 'client', at, client })
  if (!yes) return next
  const record = next.ideas[id]
  const text = `${approvedText(record)} The client: ${answer.trim()}`
  return addVisionNote(next, { goal: record.goal, text, source: 'client', by: 'client', at })
}

/** The ideas on the board, and the open ones by whose turn it is. */
export function ideasView(board) {
  const ideas = Object.values(ideasOf(board))
  const waiting = state => ideas.filter(idea => idea.state === state).map(idea => idea.id)
  return {
    ideas, with_lead: waiting('with_lead'), with_ba: waiting('with_ba'),
    with_client: waiting('with_client'),
  }
}
