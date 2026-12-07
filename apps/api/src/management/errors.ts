import type { ErrorCode } from '../../../../packages/contracts/src/tools.ts';

/** HTTP-facing management error. Public responses never carry internal messages. */
export class ManagementApiError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
    this.name = 'ManagementApiError';
  }
}
