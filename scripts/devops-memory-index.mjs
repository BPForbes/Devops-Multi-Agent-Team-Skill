// The one seam between project memory and the project index.
// The index is scripts/devops-index.mjs. It may not exist yet, or may
// fail; memory then goes on without it.

/** Loads the index module; the import is dynamic, so a missing file is an error caught here. */
const loadIndex = () => import('./devops-index.mjs')

/** The index module from `load`, or undefined when it is absent or does not load. */
async function indexModule(load) {
  try {
    return await load()
  } catch {
    return undefined
  }
}

/** Whether the project has a stored index; a module that cannot say is taken at its word. */
async function hasIndex(index, dest) {
  if (typeof index.readIndex !== 'function') return true
  try {
    return (await index.readIndex(dest)) !== null
  } catch {
    return true
  }
}

/**
 * Re-indexes the touched paths of an index that already exists; { indexed: false } when there is
 * none, so a commit never builds a first index.
 */
export async function reindexPaths(dest, paths, load = loadIndex) {
  const index = await indexModule(load)
  if (typeof index?.refreshIndex !== 'function' || paths.length === 0) return { indexed: false }
  if (!(await hasIndex(index, dest))) return { indexed: false }
  try {
    await index.refreshIndex(dest, { paths })
    return { indexed: true }
  } catch (error) {
    return { indexed: false, error: error.message }
  }
}

/** The module an indexed file belongs to, or undefined when the index cannot say. */
export async function moduleOfFile(dest, file, load = loadIndex) {
  const index = await indexModule(load)
  if (typeof index?.readIndex !== 'function') return undefined
  try {
    const found = (await index.readIndex(dest))?.files
    const row = Array.isArray(found) ? found.find(f => f.path === file) : found?.[file]
    return typeof row?.module === 'string' ? row.module : undefined
  } catch {
    return undefined
  }
}
