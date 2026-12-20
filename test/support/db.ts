import { Client, Pool } from 'pg';
import { ContractBundle } from '../../src/core/audit/audit-contract';
import { createPrisma, PrismaClient } from '../../src/infra/prisma/prisma.service';
import { urls } from './env';

export interface TestDb {
  admin: Pool;
  prisma: PrismaClient;
  reset(): Promise<void>;
  insertBundle(b: ContractBundle): Promise<void>;
  close(): Promise<void>;
}

const AUDIT_TABLES = [
  'approved_event', 'extraction', 'document', 'exception_decision', 'audit_exception', 'manual_review_item', 'ledger_entry',
  'invoice_entry', 'measurement', 'price_version', 'contract_event', 'contract', 'ingestion_run', 'audit_log', 'api_user',
];
const SRC_TABLES = ['tb_anexos_ged', 'tb_faturas_sap', 'tb_medicoes_campo', 'tb_itens_lpu_origem', 'tb_contratos_mestre'];

export function openTestDb(): TestDb {
  const admin = new Pool({ connectionString: urls.superuser, max: 4 });
  const prisma = createPrisma(urls.app);
  const reset = async () => {
    await admin.query(`TRUNCATE ${AUDIT_TABLES.map((t) => `audit.${t}`).join(', ')} RESTART IDENTITY CASCADE`);
    await admin.query(`TRUNCATE ${SRC_TABLES.map((t) => `src.${t}`).join(', ')}`);
  };
  const insertBundle = async (b: ContractBundle) => {
    const c = b.contract;
    await admin.query(
      `INSERT INTO src.tb_contratos_mestre VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [c.cd_contrato, c.cd_categoria, c.cd_regional, c.dt_inicio_orig, c.dt_fim_orig, c.dt_prorrogacao_fim, c.vl_teto_inicial,
        c.vl_aditivo_1, c.vl_aditivo_2, c.vl_saldo_calculado, c.ds_obs_juridica],
    );
    for (const l of b.lpu) {
      await admin.query(`INSERT INTO src.tb_itens_lpu_origem VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [l.id_seq, c.cd_contrato, l.cd_item_servico, l.vl_unitario, l.dt_inicio_vigencia, l.dt_fim_vigencia, l.nr_aditivo_origem]);
    }
    for (const m of b.measurements) {
      await admin.query(`INSERT INTO src.tb_medicoes_campo VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [m.id_boletim, c.cd_contrato, m.cd_item_servico, m.dt_execucao_servico, m.dt_aprovacao_campo, m.qtd_medida, m.pct_sla_atingido]);
    }
    for (const i of b.invoices) {
      await admin.query(`INSERT INTO src.tb_faturas_sap VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [i.id_lancamento, i.nr_doc_miro, c.cd_contrato, i.id_boletim_ref, i.tp_movimento, i.dt_emissao_nf, i.qtd_faturada, i.vl_unitario_cobrado, i.vl_total_movimento]);
    }
    for (const d of b.documents) {
      await admin.query(`INSERT INTO src.tb_anexos_ged VALUES ($1,$2,$3,$4,$5,$6)`, [d.id, c.cd_contrato, d.type, d.fileName, d.uploadedAt, d.text]);
    }
  };
  return { admin, prisma, reset, insertBundle, close: async () => { await prisma.$disconnect(); await admin.end(); } };
}

/** A raw client logged in as the given role, for privilege checks. */
export async function clientAs(url: string): Promise<Client> {
  const c = new Client({ connectionString: url });
  await c.connect();
  return c;
}
