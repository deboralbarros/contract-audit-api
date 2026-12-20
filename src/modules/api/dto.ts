import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

const P = ApiProperty;
const O = ApiPropertyOptional;

export class ErrorDto {
  @P({ example: 'VERSION_CONFLICT', description: 'Código estável em inglês' }) codigo!: string;
  @P({ example: 'O registro foi alterado por outra pessoa ou já foi decidido. Recarregue e tente novamente.' }) mensagem!: string;
  @P({ type: 'object', additionalProperties: true, example: { expectedVersion: 0, currentVersion: 1, currentStatus: 'CONFIRMED' } }) detalhes!: Record<string, unknown>;
}

// ---- requests ----
export class LoginBody {
  @P({ example: 'manager' }) username!: string;
  @P({ example: 'sua-senha-de-demo' }) password!: string;
}
export class DecisionBody {
  @P({ enum: ['CONFIRM', 'DISMISS'], example: 'CONFIRM' }) decision!: 'CONFIRM' | 'DISMISS';
  @P({ example: 'Conferido com o contrato assinado', minLength: 3 }) reason!: string;
  @P({ example: 0, description: 'Versão que o cliente viu; se mudou, a resposta é 409' }) version!: number;
}
export class VersionBody {
  @P({ example: 0, description: 'Versão que o cliente viu; se mudou, a resposta é 409' }) version!: number;
}
export class RejectBody extends VersionBody {
  @P({ example: 'Data não confere com o aditivo assinado', minLength: 3 }) reason!: string;
}
export class RunExtractionBody {
  @O({ example: 'CT-018', description: 'Limita a extração a um contrato; sem ele, processa todos os candidatos' }) contract?: string;
}

// ---- responses ----
export class LoginResponse {
  @P({ example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...', description: 'JWT HS256' }) token!: string;
  @P({ enum: ['MANAGER', 'ANALYST'], example: 'MANAGER' }) role!: string;
  @P({ example: 28800 }) expiresInSeconds!: number;
}
export class HealthResponse {
  @P({ example: 'ok' }) status!: string;
}
export class IngestionResponse {
  @P({ example: '2' }) runId!: string;
  @P({ example: 0 }) processed!: number;
  @P({ example: 18, description: 'Contratos sem mudança desde a última ingestão' }) skipped!: number;
  @P({ type: 'array', items: { type: 'object', properties: { code: { type: 'string' }, error: { type: 'string' } } }, example: [] }) failed!: { code: string; error: string }[];
  @P({ type: 'object', additionalProperties: { type: 'array', items: { type: 'string' } }, example: {} }) orphanSourceRows!: Record<string, string[]>;
}
export class ContractListItem {
  @P({ example: 'CT-009' }) code!: string;
  @P({ enum: ['TELECOM', 'WORKS', 'CLEANING'], example: 'WORKS' }) category!: string;
  @P({ example: 'SUL' }) region!: string;
  @P({ example: 10000000, description: 'Teto inicial em centavos' }) ceilingCents!: number;
  @P({ example: 1 }) openExceptions!: number;
  @P({ example: 0 }) openManualReviews!: number;
}
export class ContractDetail {
  @P({ example: 'CT-009' }) code!: string;
  @P({ example: 'WORKS' }) category!: string;
  @P({ example: 'SUL' }) region!: string;
  @P({ type: String, nullable: true, example: '2025-01-01' }) startDate!: string | null;
  @P({ type: String, nullable: true, example: '2025-12-31' }) originalEndDate!: string | null;
  @P({ type: String, nullable: true, example: null }) extensionEndDate!: string | null;
  @P({ example: 10000000 }) ceilingCents!: number;
  @P({ type: Number, nullable: true, example: 2000000 }) addendum1Cents!: number | null;
  @P({ type: Number, nullable: true, example: null }) addendum2Cents!: number | null;
  @P({ type: Number, nullable: true, example: 10000000 }) declaredInitialBalanceCents!: number | null;
  @P({ example: '2026-12-19T12:00:00.000Z' }) lastIngestedAt!: string;
  @P({ example: 1 }) openExceptions!: number;
  @P({ example: 0 }) openManualReviews!: number;
  @P({ example: 0 }) extractionsPendingReview!: number;
}
export class TimelineEventDto {
  @P({ enum: ['START', 'ORIGINAL_END', 'EXTENSION', 'VALUE_ADDENDUM', 'SUSPENSION', 'TERMINATION'], example: 'SUSPENSION' }) type!: string;
  @P({ example: 'Suspensão' }) typeLabel!: string;
  @P({ example: '2025-02-12' }) startDate!: string;
  @P({ type: String, nullable: true, example: '2025-02-20' }) endDate!: string | null;
  @P({ type: Number, nullable: true, example: null }) amountCents!: number | null;
  @P({ type: Number, nullable: true, example: null }) addendumIndex!: number | null;
  @P({ enum: ['STRUCTURED_SOURCE', 'PARSED_TEXT', 'AI_APPROVED', 'HUMAN'], example: 'AI_APPROVED' }) origin!: string;
  @P({ example: 'Aprovado por IA' }) originLabel!: string;
  @P({ example: 'ged:1803' }) source!: string;
  @P({ type: String, nullable: true, example: 'entre 12 de fevereiro de 2025 e 20 de fevereiro de 2025' }) quote!: string | null;
  @P({ example: false }) needsReview!: boolean;
}
export class SuspensionDto {
  @P({ example: '2025-02-12' }) startDate!: string;
  @P({ example: '2025-02-20' }) endDate!: string;
}
export class ContractStateDto {
  @P({ example: '2025-02-15' }) date!: string;
  @P({ enum: ['IN_FORCE', 'SUSPENDED', 'TERMINATED', 'OUT_OF_TERM', 'TERM_UNDEFINED'], example: 'SUSPENDED' }) status!: string;
  @P({ example: 'Suspenso' }) statusLabel!: string;
  @P({ example: false, description: 'Data dentro da prorrogação (que não traz verba nova)' }) inExtension!: boolean;
  @P({ type: String, nullable: true, example: '2025-12-31' }) termEnd!: string | null;
  @P({ type: SuspensionDto, nullable: true }) suspension!: SuspensionDto | null;
  @P({ type: String, nullable: true, example: null }) closureCutoff!: string | null;
  @P({ example: 10000000, description: 'Teto em vigor na data, em centavos' }) ceilingCents!: number;
  @P({ example: false }) hasUnconfirmedAddendum!: boolean;
}
export class LedgerEntryDto {
  @P({ example: 1 }) seq!: number;
  @P({ example: '2025-03-10' }) date!: string;
  @P({ example: 103 }) invoiceId!: number;
  @P({ example: 600000, description: 'Estorno entra negativo' }) signedCents!: number;
  @P({ example: 600000 }) consumedCents!: number;
  @P({ example: 10000000 }) ceilingCents!: number;
  @P({ example: 9400000 }) balanceCents!: number;
  @P({ example: false }) overrun!: boolean;
}
export class BalanceDto {
  @P({ example: 'CT-009' }) contract!: string;
  @P({ example: 10000000 }) ceilingCents!: number;
  @P({ example: 10500000 }) consumedCents!: number;
  @P({ example: -500000 }) balanceCents!: number;
  @P({ example: true }) exceeded!: boolean;
  @P({ type: String, nullable: true, example: '14' }) exceptionId!: string | null;
  @P({ type: [LedgerEntryDto] }) entries!: LedgerEntryDto[];
}
export class ExceptionDecisionDto {
  @P({ enum: ['CONFIRM', 'DISMISS'] }) decision!: string;
  @P({ example: 'Conferido com o contrato' }) reason!: string;
  @P({ example: 'analyst' }) decidedBy!: string;
  @P({ example: '2026-12-19T15:00:00.000Z' }) decidedAt!: string;
}
export class ExceptionDto {
  @P({ example: '14' }) id!: string;
  @P({ example: 'CT-009' }) contract!: string;
  @P({ example: 'BALANCE_EXCEEDED' }) code!: string;
  @P({ example: 'Saldo do contrato estourado: faturamento líquido acima do teto vigente' }) description!: string;
  @P({ enum: ['HIGH', 'MEDIUM', 'LOW'], example: 'HIGH' }) severity!: string;
  @P({ example: 'Alta' }) severityLabel!: string;
  @P({ example: 'general.balance' }) ruleId!: string;
  @P({ enum: ['CONTRACT', 'BULLETIN', 'INVOICE_ENTRY', 'FISCAL_DOCUMENT'], example: 'CONTRACT' }) subjectType!: string;
  @P({ example: 'Contrato' }) subjectLabel!: string;
  @P({ example: 'CT-009' }) subjectId!: string;
  @P({ type: Number, nullable: true, example: 500000, description: 'Impacto em centavos' }) impactCents!: number | null;
  @P({ type: 'object', additionalProperties: true, example: { invoiceId: 107 } }) evidence!: unknown;
  @P({ enum: ['PENDING', 'CONFIRMED', 'DISMISSED'], example: 'PENDING' }) status!: string;
  @P({ example: 0, description: 'Enviar em POST /exceptions/:id/decision' }) version!: number;
  @P({ type: ExceptionDecisionDto, nullable: true }) decision!: ExceptionDecisionDto | null;
}
export class ManualReviewDto {
  @P({ example: '3' }) id!: string;
  @P({ example: 'CT-018' }) contract!: string;
  @P({ example: 'UNRECOGNIZED_DATE_TEXT' }) code!: string;
  @P({ example: 'Texto com data que o parser determinístico não reconhece' }) description!: string;
  @P({ example: 'ged:1803' }) source!: string;
  @P({ example: 'Fica suspensa a execução entre 12 de fevereiro de 2025 e 20 de fevereiro de 2025.' }) excerpt!: string;
  @P({ type: 'array', items: { type: 'string' }, example: [] }) rawDates!: unknown;
}
export class ExtractionDto {
  @P({ example: '1' }) id!: string;
  @P({ example: 'CT-018' }) contract!: string;
  @P({ example: 1803 }) documentId!: number;
  @P({ example: 'suspensao.txt' }) fileName!: string;
  @P({ enum: ['EXTRACTION_PENDING', 'PENDING_REVIEW', 'APPROVED', 'REJECTED'], example: 'PENDING_REVIEW' }) status!: string;
  @P({ example: 0 }) version!: number;
  @P({ example: 'gemini-3.5-flash-lite' }) model!: string;
  @P({ example: 'v1' }) promptVersion!: string;
  @P({ type: 'array', items: { type: 'object', additionalProperties: true }, example: [{ idx: 0, type: 'SUSPENSION', startDate: '2025-02-12', endDate: '2025-02-20', addendumIndex: null, quote: 'entre 12 de fevereiro de 2025 e 20 de fevereiro de 2025' }] }) proposedEvents!: unknown;
  @P({ type: 'array', items: { type: 'object', additionalProperties: true }, example: [], description: 'Campos descartados e o motivo (ex.: QUOTE_NOT_IN_TEXT)' }) discardedFields!: unknown;
  @P({ type: Number, nullable: true, example: 311 }) inputTokens!: number | null;
  @P({ type: Number, nullable: true, example: 151 }) outputTokens!: number | null;
  @P({ type: Number, nullable: true, example: 0.00047, description: 'Estimativa em US$' }) estimatedCostUsd!: number | null;
  @P({ example: 1 }) attempts!: number;
  @P({ type: String, nullable: true, example: null }) failureReason!: string | null;
  @P({ type: String, nullable: true, example: null }) decidedBy!: string | null;
  @P({ type: String, nullable: true, example: null }) rejectReason!: string | null;
}
export class ExtractionRunDto {
  @P({ example: 2, description: 'Documentos que o parser não entendeu' }) considered!: number;
  @P({ example: 0, description: 'Mesmo documento, texto, prompt e modelo: nenhuma chamada' }) cached!: number;
  @P({ example: 2 }) proposed!: number;
  @P({ example: 0, description: 'Nenhum campo com citação literal válida' }) autoRejected!: number;
  @P({ example: 0 }) failed!: number;
  @P({ example: 0, description: 'Ficaram para a próxima execução por causa dos tetos de tokens/custo' }) deferredByBudget!: number;
  @P({ example: 890 }) tokensUsed!: number;
  @P({ example: 0.00046, description: 'Estimativa em US$' }) estimatedCostUsd!: number;
}
export class ExceptionDecisionResult {
  @P({ example: '14' }) id!: string;
  @P({ enum: ['CONFIRMED', 'DISMISSED'], example: 'CONFIRMED' }) status!: string;
  @P({ example: 1 }) version!: number;
}
export class ExtractionDecisionResult {
  @P({ example: '1' }) id!: string;
  @P({ enum: ['APPROVED', 'REJECTED'], example: 'APPROVED' }) status!: string;
  @P({ example: 1 }) version!: number;
  @P({ example: true, description: 'false se o recálculo não pôde rodar agora; a próxima ingestão aplica' }) recalculated!: boolean;
}
