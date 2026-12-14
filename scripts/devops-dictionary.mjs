#!/usr/bin/env node
// The business dictionary: team lingo, and the part of the MCP each phrase
// starts.
import { argOf, isMain } from './devops-main.mjs'

/**
 * Each entry: the phrases that mean it (matched whole, any case), what it means, and what it
 * starts. `tool` is a tool of the MCP server, or null when the phrase starts a meeting item or a
 * rule rather than a call. A test keeps every `tool` a real one.
 */
export const DICTIONARY = Object.freeze([
  {
    id: 'circle-back', phrases: ['circle back', 'loop in', 'sync with', 'touch base'],
    means: 'Peer consult on an item, zero ticks', tool: 'thread_open',
    starts: 'Open a thread with the other seats; after the rework limit it is the circle-back'
      + ' rung (rework_escalate)',
  },
  {
    id: 'research', phrases: ['quick research', 'look into', 'spike'],
    means: 'Short look-up before a decision', tool: 'rework_escalate',
    starts: 'After the rework limit, the research rung; the result goes to the BA',
  },
  {
    id: 'feedback', phrases: ['feedback', 'second pair of eyes', 'sanity check'],
    means: 'Ask a seat for review', tool: 'thread_open',
    starts: 'A review thread to the Reviewer, Security or QA seat by topic',
  },
  {
    id: 'blocker', phrases: ['blocker', 'stuck', 'waiting on'],
    means: 'Something stops progress', tool: 'blocker_note',
    starts: 'Noted now and raised at the next daily (1 tick); removed without mention if it'
      + ' clears first',
  },
  {
    id: 'package', phrases: ['need a package', 'install a package', 'add a library',
      'missing tool'],
    means: 'The work needs a package or tool that is not installed', tool: 'package_request',
    starts: 'Security scans it, the team lead confirms the need, then it is installed in the'
      + ' background; work on something else meanwhile',
  },
  {
    id: 'status', phrases: ['status update', 'heads up'],
    means: 'Short progress note', tool: 'work_comment',
    starts: 'A check-in comment on the goal, read at the next daily',
  },
  {
    id: 'defer', phrases: ['park it', 'backlog it', 'defer'],
    means: 'Not now', tool: null, starts: 'The item goes to refinement',
  },
  {
    id: 'change', phrases: ['alternative approach', 'pivot', 'better solution', 'scope creep'],
    means: 'A change to the approved approach', tool: null,
    starts: 'A change proposal: the team lead, then the BA, then the client through the BA',
  },
  {
    id: 'signoff', phrases: ['sign-off', 'green light', 'approved'],
    means: 'Change accepted', tool: 'goal_signoff',
    starts: 'The signer records it; the BA updates the product vision',
  },
  {
    id: 'client', phrases: ['client ask', 'stakeholder', 'customer says'],
    means: 'Something from the human', tool: null,
    starts: 'Orchestration forwards it to the BA, who checks its records first',
  },
  {
    id: 'escalate', phrases: ['escalate'],
    means: 'Raise to the next level', tool: 'deadlock_raise',
    starts: 'The team lead raises it to the BA; a reworked goal climbs research and'
      + ' circle-back first',
  },
  {
    id: 'handoff', phrases: ['hand off', 'pass the baton', 'handover', 'transition', 'onboarding'],
    means: 'Move work or context to another seat', tool: 'handoff_send',
    starts: 'A hand-off to the other seat',
  },
  {
    id: 'budget', phrases: ['timebox', 'budget', 'buffer', 'contingency', 'padding'],
    means: 'Limit on, or room for, an item', tool: 'work_budget',
    starts: 'A budget entry on the work row',
  },
  {
    id: 'demo', phrases: ['demo', 'show and tell'],
    means: 'Show finished work', tool: 'meeting_hold', starts: 'The sprint review',
  },
  {
    id: 'retro', phrases: ['lessons learned', 'postmortem', 'what went well'],
    means: 'Look back at the sprint', tool: 'meeting_hold', starts: 'The retro',
  },
  {
    id: 'done', phrases: ['shipped', 'delivered'],
    means: 'Item finished', tool: 'goal_done', starts: 'Close the item; it appears in review',
  },
  {
    id: 'standup', phrases: ['standup', 'scrum', 'check-in'],
    means: 'Daily team sync', tool: 'meeting_hold', starts: 'The daily meeting (1 tick)',
  },
  {
    id: 'grooming', phrases: ['grooming', 'backlog refinement', 'prioritize'],
    means: 'Reorder and reevaluate the backlog', tool: 'meeting_hold', starts: 'Refinement',
  },
  {
    id: 'planning', phrases: ['sprint planning', 'kickoff'],
    means: 'Start of the sprint', tool: 'meeting_hold', starts: 'Planning',
  },
  {
    id: 'story', phrases: ['user story', 'epic', 'requirement'],
    means: 'Something to build', tool: 'story_new', starts: 'A story, sized in refinement',
  },
  {
    id: 'acceptance', phrases: ['acceptance criteria', 'definition of done'],
    means: 'When an item counts as finished', tool: 'story_check',
    starts: 'The checks QA runs on the review-to-qa hand-off',
  },
  {
    id: 'action', phrases: ['action item', 'follow up', 'to-do'],
    means: 'A task that came out of a meeting', tool: null,
    starts: 'A retro action, or a new item through the BA',
  },
  {
    id: 'offline', phrases: ['take it offline', 'parking lot'],
    means: 'Discuss it outside the meeting', tool: 'thread_open',
    starts: 'A circle back after the meeting',
  },
  {
    id: 'dependency', phrases: ['dependency', 'critical path'],
    means: 'One item waits on another', tool: null,
    starts: 'A blocker at the daily; ordered in refinement',
  },
])

const escaped = phrase => phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The entries whose phrases `text` contains (whole phrases, any case), with the phrase heard. */
export function lookupPhrase(text) {
  const heard = String(text ?? '')
  return DICTIONARY.flatMap(entry => {
    const phrase = entry.phrases.find(p => new RegExp(`(?<![\\w-])${escaped(p)}(?![\\w-])`,
      'i').test(heard))
    return phrase === undefined ? [] : [{ ...entry, phrase }]
  })
}

/**
 * What a phrase starts, with the context its tool is called with: the phrase
 * heard, the seat that said it, the item it was said about and the clock.
 */
export function triggersFor(text, { seat, item, clock } = {}) {
  const given = Object.fromEntries(Object.entries({ seat, item, clock })
    .filter(([, value]) => value !== undefined && value !== null && value !== ''))
  return lookupPhrase(text).map(({ id, phrase, means, tool, starts }) => (
    { id, phrase, means, tool, starts, context: { phrase, ...given } }))
}

/** The dictionary as a markdown table: the text of `references/business-dictionary.md`. */
export function dictionaryTable() {
  const rows = DICTIONARY.map(e => `| ${e.phrases.join(', ')} | ${e.means} | ${e.starts} | `
    + `${e.tool === null ? '-' : `\`${e.tool}\``} |`)
  return ['| Phrase (any of) | Means | Starts | Tool |', '| --- | --- | --- | --- |', ...rows]
    .join('\n')
}

if (isMain(import.meta.url)) {
  const argv = process.argv.slice(2)
  if (argv[0] === 'table') console.log(dictionaryTable())
  else if (argv[0] === 'lookup') console.log(JSON.stringify(lookupPhrase(argOf(argv, '--text')),
    null, 2))
  else {
    console.error('usage: devops-dictionary table | lookup --text TEXT')
    process.exitCode = 2
  }
}
