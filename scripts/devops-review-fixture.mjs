// A valid review request's fields for tests (16.35).
export const REVIEW_FIXTURE = Object.freeze({
  description: 'Adds the slug helper and its test.',
  pr_description: 'Adds slugify to core/util.ts with a test.',
  files: ['core/util.ts', 'core/util.test.ts'],
  commits: [{ sha: 'a'.repeat(40), subject: 'Add slugify' }],
})

/** A security review record for `item`, as the Security seat attaches it to its sign-off. */
export const securityReviewOf = item => ({
  method: '/security-review', date: '2026-11-23T09:00:00Z', item, summary: 'No findings.',
});
