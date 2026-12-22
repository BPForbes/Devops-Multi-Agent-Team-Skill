// Pure checks. Seat identity is advisory until server-issued credentials exist.

const ROLE_DENIED = Object.freeze({
  manager: ['push', 'approve', 'gate'],
})

/** Whether a role may use a tool. The manager cannot push, approve or change gates. */
export function roleMayUse(role, tool) {
  return !(ROLE_DENIED[role] ?? []).includes(tool)
}
