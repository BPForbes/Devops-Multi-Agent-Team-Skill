export type Found = { id: string; name: string; layers: string[]; evidence: string[] }

declare module 'claude-code' {
  interface PluginState {
    'devops-multi-agent-team': {
      languages: string[]
      /**
       * The skill itself; off via `/devops off` or `/devops disable`, typed by
       * the person. Those also write enabledPlugins in .claude/settings.json.
       * While off, gates, publish checks, lint-on-commit, the monitor and the
       * DevOps session card are inactive. Default on when unset.
       */
      active: boolean
      /** The branch gate; off via `/devops gates off`, typed by the person. The push check stays on. */
      gates: boolean
      /**
       * Human authorized a push (typed /devops push-ok or chat "push"); consumed by
       * the next allowed push. Holds the tree the grant was given for; false when none.
       * The person's grant is final: it authorizes one push even without QA PASS or
       * Security CLEAR (those misses are recorded under overrides).
       */
      pushAuthorized: string | false
      /** The merge reports the person's push-ok named; recorded as pushed when it is consumed. */
      pushReports?: string[]
      /** The last human push that overrode a seat gate: tree, rule, verdict seen, what, time. */
      lastOverride?: { tree: string; rule: string; verdict: string; what: string; at: string }
      /** Every human override, kept for audit. */
      overrides?: Array<{ tree: string; rule: string; verdict: string; what: string; at: string }>
      allowedBranches: string[]
      monitor: boolean
      commentAudit: 'warn' | 'strict' | 'off'
      /** Cleared by a pass. */
      checkFailures: Record<string, number>
      /** The project's standards in one line; empty when there are none. */
      standards: string
      /** The .devops/standards.json text the summary was read from, to see when it changes. */
      standardsFile: string
      /** A devops_brief call has run this session; the DevOps card is then shown. */
      briefed: boolean
      /**
       * The steps the person's chat "push" implied at the project's strictness, for
       * the tree it was given on; false after a typed push-ok or once consumed.
       */
      impliedPush: false | {
        tree: string; grant: boolean; approve: boolean; branch: boolean; risk: boolean
        missingQa: boolean; missingSecurity: boolean
      }
      /** What the last chat "push" did, shown once to the model; empty once shown. */
      impliedNote: string
    }
  }
}
