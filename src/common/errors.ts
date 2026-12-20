/** Domain errors carry a stable code; the HTTP layer maps them to a status and a pt-BR message. */
export class DomainError extends Error {
  constructor(public readonly code: DomainErrorCode, public readonly status: number, public readonly details: Record<string, unknown> = {}) {
    super(code);
    this.name = 'DomainError';
  }
}

export type DomainErrorCode =
  | 'VERSION_CONFLICT'
  | 'EXTRACTION_NOT_FOUND'
  | 'EXCEPTION_NOT_FOUND'
  | 'CONTRACT_NOT_FOUND'
  | 'REASON_REQUIRED'
  | 'INVALID_CREDENTIALS'
  | 'FORBIDDEN_ROLE';

export const conflict = (details: Record<string, unknown> = {}) => new DomainError('VERSION_CONFLICT', 409, details);
export const notFound = (code: 'EXTRACTION_NOT_FOUND' | 'EXCEPTION_NOT_FOUND' | 'CONTRACT_NOT_FOUND', details: Record<string, unknown> = {}) =>
  new DomainError(code, 404, details);
