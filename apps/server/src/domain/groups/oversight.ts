import type { GroupRole, Role } from '../../generated/prisma/enums.js';

/** Who in a parent company oversees its group (slices 56c, 56d). */
const OVERSEER_ROLES: readonly Role[] = ['STRATEGY_OFFICE', 'CEO'];

/**
 * People with a group role, and the parent's Strategy Office and MD/CEO:
 * those who set and oversee the group strategy. Never from a group view.
 */
export function overseesGroup(member: {
  roles: readonly Role[];
  groupRole: GroupRole | null | undefined;
  groupView?: boolean;
}): boolean {
  if (member.groupView) return false;
  return (
    Boolean(member.groupRole) ||
    member.roles.some((role) => OVERSEER_ROLES.includes(role))
  );
}
