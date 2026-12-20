import { parseBrDate } from '../dates/br-date';
import { toCents } from '../money/money';
import { ContractInput, ReviewItem } from '../types';

export interface RawContractRow {
  cd_contrato: string;
  cd_categoria: string;
  cd_regional: string;
  dt_inicio_orig: string | null;
  dt_fim_orig: string | null;
  dt_prorrogacao_fim: string | null;
  vl_teto_inicial: string | number;
  vl_aditivo_1: string | number | null;
  vl_aditivo_2: string | number | null;
  vl_saldo_calculado: string | number | null;
  ds_obs_juridica: string | null;
}

const blank = (v: string | null) => v == null || v.trim() === '';

/** Normalizes a source contract row. Invalid dates become null plus a review item, never a guess. */
export function normalizeContractRow(row: RawContractRow): { input: ContractInput; reviews: ReviewItem[] } {
  const reviews: ReviewItem[] = [];
  const date = (field: keyof RawContractRow, raw: string | null) => {
    if (blank(raw)) return null;
    const v = parseBrDate(raw);
    if (v === null) {
      reviews.push({ code: 'INVALID_DATE', source: `tb_contratos_mestre.${field}`, excerpt: String(raw), rawDates: [String(raw)] });
    }
    return v;
  };
  const money = (v: string | number | null) => (v == null || v === '' ? null : toCents(v));

  const startDate = date('dt_inicio_orig', row.dt_inicio_orig);
  const originalEndDate = date('dt_fim_orig', row.dt_fim_orig);
  let extensionEndDate = date('dt_prorrogacao_fim', row.dt_prorrogacao_fim);

  // An extension that ends BEFORE the original end is contradictory: it goes to review and is NOT applied, so it
  // cannot shorten the term (never presume which of the two dates is the typo).
  if (originalEndDate && extensionEndDate && extensionEndDate < originalEndDate) {
    reviews.push({
      code: 'INCONSISTENT_DATE',
      source: 'tb_contratos_mestre.dt_prorrogacao_fim',
      excerpt: `${extensionEndDate} < ${originalEndDate}`,
    });
    extensionEndDate = null;
  }

  return {
    input: {
      code: row.cd_contrato,
      category: row.cd_categoria,
      regional: row.cd_regional,
      startDate,
      originalEndDate,
      extensionEndDate,
      ceilingCents: toCents(row.vl_teto_inicial),
      addendum1Cents: money(row.vl_aditivo_1),
      addendum2Cents: money(row.vl_aditivo_2),
      declaredInitialBalanceCents: money(row.vl_saldo_calculado),
      legalNotes: blank(row.ds_obs_juridica) ? null : row.ds_obs_juridica,
    },
    reviews,
  };
}
