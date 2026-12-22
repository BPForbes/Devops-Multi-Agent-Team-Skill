#!/usr/bin/env node
// Strictness: how far the team may act on the person's behalf,
// per dimension and per role.
import { need } from './devops-board.mjs'
import { argOf, isMain } from './devops-main.mjs'
import { localValues, setLocal, unsetLocal } from './devops-publication.mjs'
import { standardRoles } from './devops-roles.mjs'

export const STRICTNESS_KEY = 'devops.strictness'
export const MIN_LEVEL = 1
export const MAX_LEVEL = 100
export const DEFAULT_LEVEL = 50
/** The highest level of the lenient band and of the middle band. */
const LOW_TOP = 33
const MID_TOP = 66
/**
 * Whether the person continues every sprint by hand: `sprints` strictness
 * above the middle band.
 */
export const continuesEachSprint = level => level > MID_TOP

/** The highest level at which a chat "push" may stand in for a missing verdict. */
const OVERRIDE_TOP = 50
const ALL = 'all'
const RESET = 'default'
const LEVEL_TEXT = /^[0-9]{1,3}$/

/** Each dimension, and what a seat does at its low, middle, high and highest level. */
export const DIMENSIONS = Object.freeze({
  security: Object.freeze({
    about: 'how far code is trusted',
    low: 'check the changed lines for the usual risks (secrets, injection, unsafe input)',
    mid: 'check the changed lines and what they call for risks; flag anything unclear',
    high: 'treat any change near input, auth, files, network or dependencies as a risk',
    max: 'trust nothing: treat every change as able to cause a breach and check it as one',
  }),
  review: Object.freeze({
    about: 'how much is reviewed',
    low: 'review the changed lines',
    mid: 'review the changed lines and the code they touch',
    high: 'review every change, its callers and its tests',
    max: 'review everything and cross-reference each change with its callers, tests and docs',
  }),
  qa: Object.freeze({
    about: 'how much is tested before QA PASS',
    low: 'run the checks the change names',
    mid: 'run the checks and test the changed paths',
    high: 'test every changed path, including the error paths',
    max: 'test every path the change can reach, error paths and edge cases included',
  }),
  prereqs: Object.freeze({
    about: "how many of the person's prerequisite steps a request implies",
    low: 'a chat "push" also approves merge reports that need a risk override',
    mid: 'a chat "push" also approves waiting merge reports and allows the branch it needs',
    high: 'a chat "push" grants the push only; the person types every other step',
    max: 'nothing is implied: the person types /devops push-ok and every other step',
  }),
  sprints: Object.freeze({
    about: 'how far sprints run without the person',
    low: 'sprints run on until the requested work is done; the loop pauses only for the person',
    mid: 'sprints run on until the requested work is done; the loop pauses only for the person',
    high: 'the loop pauses after every sprint until the person types /devops continue',
    max: 'nothing starts on its own: the person types /devops continue before every sprint',
  }),
  stories: Object.freeze({
    about: 'when a story made here needs a real issue as its counterpart',
    low: 'a virtual story needs no real counterpart',
    mid: 'a virtual story needs a real counterpart before it goes to review',
    high: 'a virtual story is held until it has a real counterpart; no work starts before',
    max: 'a virtual story is held until its real counterpart is made, which the person approves',
  }),
})
export const DIMENSION_NAMES = Object.freeze(Object.keys(DIMENSIONS))

/** The band a level falls in: low, mid, high or max. */
export function bandOf(level) {
  if (level >= MAX_LEVEL) return 'max'
  if (level > MID_TOP) return 'high'
  return level > LOW_TOP ? 'mid' : 'low'
}

const ASKS_BY_BAND = Object.freeze({ low: 1, mid: 3 })

/** The client asks one sprint allows at a level: 1 low, 3 mid, no limit above that. */
export const asksAllowed = band => ASKS_BY_BAND[band] ?? Infinity

/** The client asks one sprint allows in `dest`, at the BA's `sprints` level. */
export const sprintAsksAllowed = dest => asksAllowed(bandOf(strictnessOf(dest, 'sprints', 'ba')))

/** The git config key of a dimension, or of one role's override of it. */
const keyOf = (dimension, role) => (role === undefined
  ? `${STRICTNESS_KEY}.${dimension}` : `${STRICTNESS_KEY}.${role}.${dimension}`)

/** A level read from git config, or undefined when unset or not a whole number in range. */
function storedLevel(dest, key) {
  const values = localValues(dest, key)
  if (values.length !== 1 || !LEVEL_TEXT.test(values[0])) return undefined
  const level = Number(values[0])
  return level >= MIN_LEVEL && level <= MAX_LEVEL ? level : undefined
}

/** The level in effect for `dimension`: the role's override, else the dimension's, else the default. */
export function strictnessOf(dest, dimension, role) {
  need(DIMENSION_NAMES.includes(dimension), `unknown strictness dimension: ${dimension}`)
  const own = role === undefined ? undefined : storedLevel(dest, keyOf(dimension, role))
  return own ?? storedLevel(dest, keyOf(dimension)) ?? DEFAULT_LEVEL
}

/** The level in effect for every dimension, for one role or for the team. */
export function levelsOf(dest, role) {
  return Object.fromEntries(DIMENSION_NAMES.map(name => [name, strictnessOf(dest, name, role)]))
}

/** The roles that override at least one dimension, with their overrides. */
function roleOverrides(dest) {
  const out = {}
  for (const role of standardRoles()) {
    for (const name of DIMENSION_NAMES) {
      const level = storedLevel(dest, keyOf(name, role))
      if (level !== undefined) out[role] = { ...out[role], [name]: level }
    }
  }
  return out
}

/** What each level means for a seat, as one line per dimension. */
export function guidanceOf(levels) {
  return Object.fromEntries(Object.entries(levels)
    .map(([name, level]) => [name, `${level}: ${DIMENSIONS[name][bandOf(level)]}`]))
}

/** The `strictness` word's view: the levels, the role overrides and what they mean. */
export function strictnessView(dest, role) {
  const levels = levelsOf(dest, role)
  return {
    role: role ?? null, levels, roles: roleOverrides(dest), guidance: guidanceOf(levels),
    scale: `${MIN_LEVEL} (lenient) to ${MAX_LEVEL} (strictest); unset is ${DEFAULT_LEVEL}`,
  }
}

/** The level a typed value names: a whole number in range, or null for `default`. */
function levelValue(value) {
  if (value === RESET) return null
  const text = String(value)
  const level = LEVEL_TEXT.test(text) ? Number(text) : Number.NaN
  need(level >= MIN_LEVEL && level <= MAX_LEVEL,
    `a strictness level is a whole number from ${MIN_LEVEL} to ${MAX_LEVEL}, or ${RESET}`)
  return level
}

/** The dimension that pauses the whole loop, so it is set for the team and never for one role. */
const TEAM_WIDE = 'sprints'

/** Sets `dimension` (or `all`) to `level` for the team or one role. Only the person's word reaches this. */
export function setStrictness(dest, { dimension, level, role }) {
  const every = role === undefined ? DIMENSION_NAMES : DIMENSION_NAMES.filter(n => n !== TEAM_WIDE)
  const names = dimension === ALL ? every : [dimension]
  need(names.every(name => DIMENSION_NAMES.includes(name)),
    `the dimension is ${[...DIMENSION_NAMES, ALL].join(', ')}`)
  need(role === undefined || !names.includes(TEAM_WIDE),
    `${TEAM_WIDE} is the whole loop's setting and has no role override`)
  need(role === undefined || standardRoles().includes(role), `unknown role: ${role}`)
  const value = levelValue(level)
  for (const name of names) {
    if (value === null) unsetLocal(dest, keyOf(name, role))
    else setLocal(dest, keyOf(name, role), value)
  }
  return strictnessView(dest, role)
}

/**
 * What the person's chat "push" stands for at these levels: the grant, the
 * waiting reports it approves, whether a report that needs a risk override is
 * approved, whether the branch the push needs may be created, and whether a
 * missing QA PASS or Security CLEAR may be passed over.
 */
export function impliedSteps(levels) {
  const { prereqs, qa, security, review } = levels
  const verdictsMayLapse = qa <= OVERRIDE_TOP && security <= OVERRIDE_TOP
  return {
    grant: prereqs < MAX_LEVEL,
    approve: prereqs <= MID_TOP,
    branch: prereqs <= MID_TOP,
    risk: prereqs <= LOW_TOP && verdictsMayLapse && review <= OVERRIDE_TOP,
    missingQa: qa <= OVERRIDE_TOP,
    missingSecurity: security <= OVERRIDE_TOP,
  }
}

const USAGE = 'usage: devops-strictness implied|show --dest DIR [--role ROLE]'

/** The command line: `implied` for the hook's chat push, `show` for a role's levels. */
function main(argv) {
  const [command] = argv
  const dest = argOf(argv, '--dest')
  need(dest !== undefined && ['implied', 'show'].includes(command), USAGE)
  const role = argOf(argv, '--role')
  const levels = levelsOf(dest, role)
  const out = command === 'implied' ? { levels, steps: impliedSteps(levels) }
    : strictnessView(dest, role)
  console.log(JSON.stringify(out))
  return 0
}

if (isMain(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (error) {
    console.error(`devops-strictness: ${error.message}`)
    process.exitCode = 2
  }
}
