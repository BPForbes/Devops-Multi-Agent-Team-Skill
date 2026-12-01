// A valid review request's fields for tests (16.35).
export const REVIEW_FIXTURE = Object.freeze({
  description: 'Adds the slug helper and its test.',
  pr_description: 'Adds slugify to core/util.ts with a test.',
  files: ['core/util.ts', 'core/util.test.ts'],
  commits: [{ sha: 'a'.repeat(40), subject: 'Add slugify' }],
})
