// S-68: a stage pass or send-back is filed only by a seat holding the role the
// kind comes from, so no seat skips the research or BA step for another.
import assert from 'node:assert/strict'
import test from 'node:test'

import { GOAL, SEAT, TEAM, makeProject, readBoard } from '../scripts/devops-acceptance-fixture.mjs'
import { makeHandoff } from '../scripts/devops-handoff.mjs'
import { boardChange } from '../scripts/devops-orchestrate.mjs'
import { ARTIFACTS } from '../scripts/devops-review-fixture.mjs'
import { openServer } from './mcp-test-client.mjs'

const ITEM = 'item-3c9e41'

/** Sends `kind` as `seat` to the server bound to it. */
async function send(dest, seat, kind, more = {}) {
  const c = await openServer(dest, seat)
  try {
    const payload = makeHandoff(kind, {
      item: ITEM, goal: GOAL, signedBy: seat, fromAgent: seat, fromTeam: TEAM, toTeam: TEAM,
      created: '2026-11-23T10:00:00Z', artifacts: ARTIFACTS, ...more,
    })
    return await c.call('handoff_send', { dest, caller: seat, payload })
  } finally {
    c.close()
  }
}

const blamed = {
  reason: 'the demo fails', blame: { agent: SEAT.coder, team: TEAM }, toTeam: 'team-000002',
}

test('a seat without the kind\'s role cannot file a research pass or a BA step', async () => {
  const { dest } = makeProject()
  const before = Object.keys(readBoard(dest).handoffs).length
  for (const [kind, more] of [['research-to-coder'], ['ba-signoff'], ['ba-send-back', blamed]]) {
    for (const seat of [SEAT.coder, SEAT.lead, SEAT.outsider]) {
      const out = await send(dest, seat, kind, more)
      assert.equal(out.isError, true, `${kind} by ${seat}: ${out.text}`)
      assert.match(out.text, /needs sender/)
    }
  }
  assert.equal(Object.keys(readBoard(dest).handoffs).length, before)
})

test('the research seat on the goal and the BA still file their steps', async () => {
  const { dest } = makeProject()
  boardChange(dest, board => {
    board.assignments['work-0b0b0b'] = {
      goal: GOAL, job: 'researcher', agent: SEAT.coder2, team: TEAM, state: 'done',
    }
    return { board }
  })
  const research = await send(dest, SEAT.coder2, 'research-to-coder')
  assert.equal(research.isError, false, research.text)
  // The BA is let in; the stage order still asks for Security's clear first.
  const passed = await send(dest, SEAT.ba, 'ba-signoff')
  assert.match(passed.text, /waits for a clear security-signoff/)
  const back = await send(dest, SEAT.ba, 'ba-send-back', blamed)
  assert.match(back.text, /waits for a clear security-signoff/)
})
