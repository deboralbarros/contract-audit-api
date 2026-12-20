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

/**
 * Validation problems shown to the client (`detalhes.campos[].problema`), translated by KIND of zod issue so the
 * API never leaks zod's English defaults. The { campo, problema } shape and the error codes do not change.
 */
export interface ValidationIssue {
  code: string;
  path: PropertyKey[];
  input?: unknown;
  expected?: string;
  origin?: string;
  minimum?: number | bigint;
  maximum?: number | bigint;
  inclusive?: boolean;
  values?: unknown[];
  keys?: string[];
}

export const VALIDATION_MESSAGES = {
  missing: 'campo obrigatório',
  notObject: 'o corpo da requisição deve ser um objeto JSON',
  wrongType: { string: 'deve ser um texto', number: 'deve ser um número', int: 'deve ser um número inteiro', boolean: 'deve ser verdadeiro ou falso', object: 'deve ser um objeto JSON', array: 'deve ser uma lista', other: 'tipo de valor inválido' },
  empty: 'não pode ser vazio',
  tooShort: (n: number) => `muito curto: use pelo menos ${n} caracteres`,
  tooLong: (n: number) => `muito longo: use no máximo ${n} caracteres`,
  tooFewItems: (n: number) => `use pelo menos ${n} itens`,
  tooManyItems: (n: number) => `use no máximo ${n} itens`,
  numberMin: (n: number, inclusive: boolean) => (inclusive ? `deve ser maior ou igual a ${n}` : `deve ser maior que ${n}`),
  numberMax: (n: number, inclusive: boolean) => (inclusive ? `deve ser menor ou igual a ${n}` : `deve ser menor que ${n}`),
  invalidOption: (values: unknown[]) => `valor inválido: use um de ${values.map(String).join(', ')}`,
  invalidFormat: 'formato inválido',
  unknownField: 'campo desconhecido',
  other: 'valor inválido',
} as const;

/** Problems found by hand-written checks of path and query parameters (same { campo, problema } shape). */
export const PARAM_PROBLEMS = {
  idNotInteger: 'deve ser um número inteiro positivo',
  dateInvalid: 'use uma data válida no formato AAAA-MM-DD',
  option: (values: string[]) => VALIDATION_MESSAGES.invalidOption(values),
} as const;

const MSG = VALIDATION_MESSAGES;
const num = (v: number | bigint | undefined) => Number(v ?? 0);

function problemFor(i: ValidationIssue): string {
  // zod reports a missing enum value as invalid_value and other missing values as invalid_type; both have no input.
  if ((i.code === 'invalid_type' || i.code === 'invalid_value') && i.input === undefined) return MSG.missing;
  switch (i.code) {
    case 'invalid_type': {
      if (i.path.length === 0) return MSG.notObject;
      const kind = (i.expected ?? 'other') as keyof typeof MSG.wrongType;
      return MSG.wrongType[kind] ?? MSG.wrongType.other;
    }
    case 'too_small':
      if (i.origin === 'string') return num(i.minimum) <= 1 ? MSG.empty : MSG.tooShort(num(i.minimum));
      if (i.origin === 'array') return MSG.tooFewItems(num(i.minimum));
      return MSG.numberMin(num(i.minimum), i.inclusive !== false);
    case 'too_big':
      if (i.origin === 'string') return MSG.tooLong(num(i.maximum));
      if (i.origin === 'array') return MSG.tooManyItems(num(i.maximum));
      return MSG.numberMax(num(i.maximum), i.inclusive !== false);
    case 'invalid_value':
      return MSG.invalidOption(i.values ?? []);
    case 'invalid_format':
      return MSG.invalidFormat;
    default:
      return MSG.other;
  }
}

/** Issues -> [{ campo, problema }]. An unknown key becomes one entry per key, named after the key. */
export function validationDetails(issues: ValidationIssue[]): { campo: string; problema: string }[] {
  return issues.flatMap((i) =>
    i.code === 'unrecognized_keys'
      ? (i.keys ?? []).map((k) => ({ campo: [...i.path, k].join('.'), problema: MSG.unknownField }))
      : [{ campo: i.path.length ? i.path.join('.') : '(corpo)', problema: problemFor(i) }],
  );
}
