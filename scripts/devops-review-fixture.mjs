// A valid review request's fields for tests.
const SHA_LENGTH = 40
const SHA = 'a'.repeat(SHA_LENGTH)
export const REVIEW_FIXTURE = Object.freeze({
  description: 'Adds the slug helper and its test.',
  pr_description: 'Adds slugify to core/util.ts with a test.',
  files: ['core/util.ts', 'core/util.test.ts'],
  commits: [{ sha: SHA, subject: 'Add slugify' }],
})

/** A security review record for `item`, as the Security seat attaches it to its sign-off. */
export const securityReviewOf = item => ({
  method: '/security-review', date: '2026-11-23T09:00:00Z', item, summary: 'No findings.',
});

/** Branch, commit and tree a pass carries so the next stage works on the same tree. */
export const ARTIFACTS = Object.freeze({
  branch: 'side/core', commit: SHA, tree: 'b'.repeat(SHA_LENGTH), files: ['core/util.ts'],
});
