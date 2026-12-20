import { IsoDate, parseBrDate } from '../dates/br-date';
import { Cents, toCents } from '../money/money';
import { PriceRow } from '../pricing/price-versions';
import { MovementType } from '../balance/ledger';
import { ReviewItem } from '../types';

export interface RawLpuRow {
  id_seq: number; cd_item_servico: string; vl_unitario: string | number;
  dt_inicio_vigencia: string | null; dt_fim_vigencia: string | null; nr_aditivo_origem: number | null;
}
export interface RawMeasurementRow {
  id_boletim: number; cd_item_servico: string; dt_execucao_servico: string | null;
  dt_aprovacao_campo: string | null; qtd_medida: string | number; pct_sla_atingido: string | number | null;
}
export interface RawInvoiceRow {
  id_lancamento: number; nr_doc_miro: string; id_boletim_ref: number | null; tp_movimento: string;
  dt_emissao_nf: string | null; qtd_faturada: string | number; vl_unitario_cobrado: string | number; vl_total_movimento: string | number;
}

export interface Measurement {
  id: number; itemCode: string; executionDate: IsoDate | null; approvalDate: IsoDate | null;
  qty: number; slaPct: number | null;
}
export interface Invoice {
  id: number; docNumber: string; boletimRef: number | null; type: MovementType;
  issueDate: IsoDate | null; qty: number; unitPriceCents: Cents; totalCents: Cents;
}

const blank = (v: string | null | undefined) => v == null || v.trim() === '';

/** Reads a DD/MM/YYYY column. Missing -> DATA_AUSENTE (when required); malformed -> DATA_INVALIDA; future -> DATA_FUTURA. */
function readDate(raw: string | null, source: string, reviews: ReviewItem[], today: IsoDate, required: boolean): IsoDate | null {
  if (blank(raw)) {
    if (required) reviews.push({ code: 'DATA_AUSENTE', source, excerpt: '' });
    return null;
  }
  const v = parseBrDate(raw);
  if (v === null) {
    reviews.push({ code: 'DATA_INVALIDA', source, excerpt: String(raw), rawDates: [String(raw)] });
    return null;
  }
  if (v > today) reviews.push({ code: 'DATA_FUTURA', source, excerpt: v, rawDates: [String(raw)] });
  return v;
}

export function normalizeLpuRows(rows: RawLpuRow[], today: IsoDate): { rows: PriceRow[]; reviews: ReviewItem[] } {
  const reviews: ReviewItem[] = [];
  const out = rows.map((r) => ({
    seq: r.id_seq,
    itemCode: r.cd_item_servico,
    unitPriceCents: toCents(r.vl_unitario),
    validFrom: readDate(r.dt_inicio_vigencia, `tb_itens_lpu_origem.dt_inicio_vigencia#${r.id_seq}`, reviews, today, false),
    validTo: readDate(r.dt_fim_vigencia, `tb_itens_lpu_origem.dt_fim_vigencia#${r.id_seq}`, reviews, today, false),
    addendumOrigin: r.nr_aditivo_origem,
  }));
  return { rows: out, reviews };
}

export function normalizeMeasurements(rows: RawMeasurementRow[], today: IsoDate): { rows: Measurement[]; reviews: ReviewItem[] } {
  const reviews: ReviewItem[] = [];
  const out = rows.map((r) => ({
    id: r.id_boletim,
    itemCode: r.cd_item_servico,
    executionDate: readDate(r.dt_execucao_servico, `tb_medicoes_campo.dt_execucao_servico#${r.id_boletim}`, reviews, today, true),
    approvalDate: readDate(r.dt_aprovacao_campo, `tb_medicoes_campo.dt_aprovacao_campo#${r.id_boletim}`, reviews, today, false),
    qty: Number(r.qtd_medida),
    slaPct: r.pct_sla_atingido == null ? null : Number(r.pct_sla_atingido),
  }));
  return { rows: out, reviews };
}

export function normalizeInvoices(rows: RawInvoiceRow[], today: IsoDate): { rows: Invoice[]; reviews: ReviewItem[] } {
  const reviews: ReviewItem[] = [];
  const out: Invoice[] = rows.map((r) => ({
    id: r.id_lancamento,
    docNumber: r.nr_doc_miro,
    boletimRef: r.id_boletim_ref,
    type: r.tp_movimento === 'ESTORNO' ? 'ESTORNO' : 'FATURA',
    issueDate: readDate(r.dt_emissao_nf, `tb_faturas_sap.dt_emissao_nf#${r.id_lancamento}`, reviews, today, true),
    qty: Number(r.qtd_faturada),
    unitPriceCents: toCents(r.vl_unitario_cobrado),
    totalCents: Math.abs(toCents(r.vl_total_movimento)),
  }));
  return { rows: out, reviews };
}
