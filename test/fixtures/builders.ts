import { auditContract, AuditResult, ContractBundle } from '../../src/core/audit/audit-contract';
import { RuleEngine } from '../../src/core/rules/engine';
import { defaultRegistry } from '../../src/core/rules/registry';
import { RawInvoiceRow, RawLpuRow, RawMeasurementRow } from '../../src/core/normalize/rows';
import { RawContractRow } from '../../src/core/normalize/contract';

export const TODAY = '2026-12-19';

export const lpu = (over: Partial<RawLpuRow> = {}): RawLpuRow => ({
  id_seq: 1, cd_item_servico: 'SVC-A', vl_unitario: '100.00', dt_inicio_vigencia: '01/01/2025',
  dt_fim_vigencia: null, nr_aditivo_origem: null, ...over,
});

export const meas = (over: Partial<RawMeasurementRow> = {}): RawMeasurementRow => ({
  id_boletim: 1, cd_item_servico: 'SVC-A', dt_execucao_servico: '10/02/2025', dt_aprovacao_campo: '12/02/2025',
  qtd_medida: '100', pct_sla_atingido: '99', ...over,
});

export const inv = (over: Partial<RawInvoiceRow> = {}): RawInvoiceRow => ({
  id_lancamento: 1, nr_doc_miro: 'D1', id_boletim_ref: 1, tp_movimento: 'FATURA', dt_emissao_nf: '20/02/2025',
  qtd_faturada: '100', vl_unitario_cobrado: '100.00', vl_total_movimento: '10000.00', ...over,
});

/** A clean contract: one bulletin, one invoice at the LPU price, inside the term, well within the ceiling. */
export function cleanBundle(over: Partial<Omit<ContractBundle, 'contract'>> & { category?: string; contract?: Partial<RawContractRow> } = {}): ContractBundle {
  const { category, contract, ...rest } = over;
  return {
    contract: {
      cd_contrato: 'CT-TEST', cd_categoria: category ?? 'CLEANING', cd_regional: 'SUL',
      dt_inicio_orig: '01/01/2025', dt_fim_orig: '31/12/2025', dt_prorrogacao_fim: null,
      vl_teto_inicial: '100000.00', vl_aditivo_1: null, vl_aditivo_2: null, vl_saldo_calculado: '100000.00',
      ds_obs_juridica: null, ...contract,
    },
    lpu: [lpu()], measurements: [meas()], invoices: [inv()], documents: [], approvedEvents: [], ...rest,
  };
}

export const engine = () => new RuleEngine(defaultRegistry());

export const audit = (b: ContractBundle): AuditResult => auditContract(b, engine(), TODAY);
export const codes = (r: AuditResult) => r.findings.map((f) => f.code).sort();
export const reviewCodes = (r: AuditResult) => r.reviews.map((x) => x.code).sort();

export const doc = (id: number, type: string, text: string | null) => ({ id, type, fileName: `doc-${id}.txt`, uploadedAt: '01/01/2025', text });
