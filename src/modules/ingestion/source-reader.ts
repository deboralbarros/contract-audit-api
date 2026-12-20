import { createHash } from 'crypto';
import { ContractBundle } from '../../core/audit/audit-contract';
import { ApprovedEvent } from '../../core/timeline/timeline';
import { PrismaClient } from '../../infra/prisma/prisma.service';
import { toIso } from '../../infra/prisma/convert';

type Db = Pick<PrismaClient, 'tb_contratos_mestre' | 'tb_itens_lpu_origem' | 'tb_medicoes_campo' | 'tb_faturas_sap' | 'tb_anexos_ged' | 'approvedEvent'>;

/** Bump when rules or normalization change, so unchanged source rows are re-audited. */
export const ENGINE_VERSION = '1';

export async function listSourceContractCodes(db: Pick<PrismaClient, 'tb_contratos_mestre'>): Promise<string[]> {
  const rows = await db.tb_contratos_mestre.findMany({ select: { cd_contrato: true }, orderBy: { cd_contrato: 'asc' } });
  return rows.map((r) => r.cd_contrato);
}

/** Reads everything the source holds about one contract. Read-only: this role cannot write to "src". */
export async function readBundle(db: Db, code: string): Promise<ContractBundle | null> {
  const contract = await db.tb_contratos_mestre.findUnique({ where: { cd_contrato: code } });
  if (!contract) return null;
  const [lpu, measurements, invoices, docs, approved] = await Promise.all([
    db.tb_itens_lpu_origem.findMany({ where: { cd_contrato: code }, orderBy: { id_seq: 'asc' } }),
    db.tb_medicoes_campo.findMany({ where: { cd_contrato: code }, orderBy: { id_boletim: 'asc' } }),
    db.tb_faturas_sap.findMany({ where: { cd_contrato: code }, orderBy: { id_lancamento: 'asc' } }),
    db.tb_anexos_ged.findMany({ where: { cd_contrato: code }, orderBy: { id_anexo: 'asc' } }),
    db.approvedEvent.findMany({ where: { contractCode: code }, orderBy: [{ extractionId: 'asc' }, { idx: 'asc' }] }),
  ]);
  const dec = (d: { toString(): string } | null) => (d === null ? null : d.toString());
  return {
    contract: {
      ...contract,
      vl_teto_inicial: contract.vl_teto_inicial.toString(),
      vl_aditivo_1: dec(contract.vl_aditivo_1),
      vl_aditivo_2: dec(contract.vl_aditivo_2),
      vl_saldo_calculado: dec(contract.vl_saldo_calculado),
    },
    lpu: lpu.map((r) => ({ ...r, vl_unitario: r.vl_unitario.toString() })),
    measurements: measurements.map((r) => ({
      id_boletim: r.id_boletim, cd_item_servico: r.cd_item_servico, dt_execucao_servico: r.dt_execucao_servico,
      dt_aprovacao_campo: r.dt_aprovacao_campo, qtd_medida: r.qtd_medida.toString(), pct_sla_atingido: dec(r.pct_sla_atingido),
    })),
    invoices: invoices.map((r) => ({
      id_lancamento: r.id_lancamento, nr_doc_miro: r.nr_doc_miro, id_boletim_ref: r.id_boletim_ref, tp_movimento: r.tp_movimento,
      dt_emissao_nf: r.dt_emissao_nf, qtd_faturada: r.qtd_faturada.toString(),
      vl_unitario_cobrado: r.vl_unitario_cobrado.toString(), vl_total_movimento: r.vl_total_movimento.toString(),
    })),
    documents: docs.map((d) => ({ id: d.id_anexo, type: d.tp_documento, fileName: d.nm_arquivo, uploadedAt: d.dt_upload, text: d.conteudo_extraido_txt })),
    approvedEvents: approved.map<ApprovedEvent>((a) => ({
      type: a.type as ApprovedEvent['type'], startDate: toIso(a.startDate) as string, endDate: toIso(a.endDate),
      addendumIndex: (a.addendumIndex as 1 | 2 | null) ?? null, quote: a.quote, sourceRef: a.sourceRef,
    })),
  };
}

/** Identity of an ingestion input: source rows + approved events + engine version + injected "today". */
export function bundleHash(bundle: ContractBundle, today: string): string {
  const h = createHash('sha256');
  h.update(JSON.stringify({ engine: ENGINE_VERSION, today, bundle }));
  return h.digest('hex');
}

export const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');
