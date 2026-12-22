import type { SetResponseInput } from '@sims/contracts';
import type { AuthContext } from '../auth/index.js';

/** The fields that record a latest response, or clear it (slice 49a). */
export function responseData(
  caller: AuthContext,
  input: SetResponseInput,
  now: Date,
) {
  return input.response
    ? {
        response: input.response,
        respondedAt: now,
        respondedById: caller.membershipId,
      }
    : { response: null, respondedAt: null, respondedById: null };
}
