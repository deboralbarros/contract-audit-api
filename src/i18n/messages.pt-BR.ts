/**
 * Every text shown to the client lives here (pt-BR). The core and the API speak in English codes;
 * this module maps each code to its label. The parity test fails if a code has no label.
 */
import { CONTRACT_STATUSES } from '../core/timeline/state';
import { EVENT_ORIGINS, EVENT_TYPES, REVIEW_CODES } from '../core/types';
import { FINDING_CODES, SEVERITIES, SUBJECT_TYPES } from '../core/rules/types';

type Labels<T extends readonly string[]> = Record<T[number], string>;

export const FINDING_LABELS: Labels<typeof FINDING_CODES> = {
  PRICE_ABOVE_LPU: 'Preço cobrado acima da LPU vigente na data de execução do serviço',
  NO_LPU_IN_FORCE: 'Nenhuma LPU vigente para o item na data de execução do serviço',
  BILLED_QTY_EXCEEDS_MEASURED: 'Quantidade faturada maior que a quantidade medida em campo',
  TOTAL_MISMATCH: 'Valor total do lançamento diferente de quantidade × preço unitário',
  EXECUTION_DURING_SUSPENSION: 'Serviço faturado foi executado durante a suspensão do contrato',
  EXECUTION_AFTER_CUTOFF: 'Serviço faturado foi executado após a data de corte do encerramento',
  EXECUTION_OUT_OF_TERM: 'Serviço faturado foi executado fora do prazo de vigência do contrato',
  ORPHAN_INVOICE: 'Fatura sem boletim de medição correspondente',
  INVOICE_BEFORE_BULLETIN: 'Fatura emitida antes da aprovação do boletim de medição',
  REVERSAL_EXCEEDS_INVOICE: 'Estorno maior que o valor faturado no documento',
  BALANCE_EXCEEDED: 'Saldo do contrato estourado: faturamento líquido acima do teto vigente',
  EXTENSION_WITHOUT_FUNDS: 'Saldo estourado em serviço executado na prorrogação, que não trouxe nova verba',
  ADDENDA_ABOVE_LIMIT: 'Aditivos de valor acima do limite da categoria',
  SLA_BELOW_TARGET: 'SLA efetivo abaixo da meta',
  SLA_CRITICAL: 'SLA efetivo em nível crítico',
  MEASUREMENT_WITHOUT_FIELD_APPROVAL: 'Medição faturada sem data de aprovação de campo',
};

export const REVIEW_LABELS: Labels<typeof REVIEW_CODES> = {
  INVALID_DATE: 'Data inválida na origem; nenhum valor foi presumido',
  INCONSISTENT_DATE: 'Datas inconsistentes entre si',
  MISSING_DATE: 'Data obrigatória ausente',
  FUTURE_DATE: 'Data posterior à data de referência da auditoria',
  AMBIGUOUS_INVOICE_LINK: 'Mais de um boletim possível para a fatura; vínculo não presumido',
  UNRECOGNIZED_DATE_TEXT: 'Texto jurídico com data em formato não reconhecido',
  INCOMPLETE_SUSPENSION_PERIOD: 'Suspensão sem período completo no texto',
  INVERTED_SUSPENSION_PERIOD: 'Suspensão com data final anterior à inicial',
  TERMINATION_WITHOUT_CUTOFF: 'Encerramento sem data de corte explícita',
  CONFLICTING_CUTOFF: 'Datas de corte conflitantes entre os documentos',
  ADDENDUM_WITHOUT_INDEX: 'Efeito de aditivo sem indicação de qual aditivo',
  CONFLICTING_ADDENDUM_DATE: 'Datas de efeito conflitantes para o mesmo aditivo',
  ADDENDUM_WITHOUT_EFFECT_DATE: 'Aditivo sem data de efeito; considerado válido desde o início do contrato',
  AI_DIVERGES_FROM_PARSER: 'Evento proposto pela IA diverge do que o texto estruturado já informa',
  OPENING_BALANCE_MISMATCH: 'Saldo inicial declarado diferente do calculado',
  OVERLAPPING_LPU: 'Versões de preço da LPU com vigências sobrepostas',
  LPU_WITHOUT_START: 'Versão de preço da LPU sem data de início',
};

export const STATUS_LABELS: Labels<typeof CONTRACT_STATUSES> = {
  IN_FORCE: 'Vigente',
  SUSPENDED: 'Suspenso',
  TERMINATED: 'Encerrado',
  OUT_OF_TERM: 'Fora do prazo de vigência',
  TERM_UNDEFINED: 'Vigência indefinida',
};

export const EVENT_TYPE_LABELS: Labels<typeof EVENT_TYPES> = {
  START: 'Início da vigência',
  ORIGINAL_END: 'Fim original da vigência',
  EXTENSION: 'Prorrogação de prazo',
  VALUE_ADDENDUM: 'Aditivo de valor',
  SUSPENSION: 'Suspensão',
  TERMINATION: 'Encerramento (data de corte)',
};

export const ORIGIN_LABELS: Labels<typeof EVENT_ORIGINS> = {
  STRUCTURED_SOURCE: 'Origem estruturada',
  PARSED_TEXT: 'Texto jurídico interpretado',
  AI_APPROVED: 'IA aprovada por gestor',
  HUMAN: 'Decisão humana',
};

export const SEVERITY_LABELS: Labels<typeof SEVERITIES> = { HIGH: 'Alta', MEDIUM: 'Média', LOW: 'Baixa' };

export const SUBJECT_LABELS: Labels<typeof SUBJECT_TYPES> = {
  CONTRACT: 'Contrato',
  BULLETIN: 'Boletim de medição',
  INVOICE_ENTRY: 'Lançamento de fatura',
  FISCAL_DOCUMENT: 'Documento fiscal',
};

/** Label for any code; unknown codes are returned as-is so nothing disappears silently. */
export const labelFor = (code: string): string =>
  ({ ...FINDING_LABELS, ...REVIEW_LABELS } as Record<string, string>)[code] ?? code;

/** Client-facing error messages. Codes stay in English; the parity test fails if one has no text. */
export const ERROR_CODES = [
  'VERSION_CONFLICT', 'EXTRACTION_NOT_FOUND', 'EXCEPTION_NOT_FOUND', 'CONTRACT_NOT_FOUND',
  'INVALID_CREDENTIALS', 'FORBIDDEN_ROLE', 'UNAUTHENTICATED', 'INVALID_REQUEST', 'ROUTE_NOT_FOUND', 'INTERNAL_ERROR', 'AI_UNAVAILABLE',
] as const;

export const ERROR_MESSAGES: Record<(typeof ERROR_CODES)[number], string> = {
  VERSION_CONFLICT: 'O registro foi alterado por outra pessoa ou já foi decidido. Recarregue e tente novamente.',
  EXTRACTION_NOT_FOUND: 'Extração não encontrada.',
  EXCEPTION_NOT_FOUND: 'Exceção não encontrada.',
  CONTRACT_NOT_FOUND: 'Contrato não encontrado.',
  INVALID_CREDENTIALS: 'Usuário ou senha inválidos.',
  FORBIDDEN_ROLE: 'Seu perfil não tem permissão para esta operação.',
  UNAUTHENTICATED: 'Autenticação necessária: envie um token válido no cabeçalho Authorization.',
  INVALID_REQUEST: 'Requisição inválida. Veja os detalhes.',
  ROUTE_NOT_FOUND: 'Rota não encontrada.',
  INTERNAL_ERROR: 'Erro interno. Tente novamente mais tarde.',
  AI_UNAVAILABLE: 'O serviço de IA está indisponível. Nenhuma proposta foi gerada; os documentos continuam como "extração pendente" e o cálculo determinístico não foi afetado.',
};
