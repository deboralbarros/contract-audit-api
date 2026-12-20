import { RuleEngine } from '../../src/core/rules/engine';
import { defaultRegistry } from '../../src/core/rules/registry';
import { IngestionService } from '../../src/modules/ingestion/ingestion.service';
import { inv, meas } from '../fixtures/builders';
import { bundleFor } from '../support/bundles';
import { clientAs, openTestDb, TestDb } from '../support/db';
import { urls } from '../support/env';

const TODAY = '2026-12-19';
let db: TestDb;
const service = (engine = new RuleEngine(defaultRegistry())) => new IngestionService(db.prisma, engine, TODAY, () => new Date('2026-12-19T12:00:00Z'));
const count = async (table: string) => Number((await db.admin.query(`SELECT count(*) FROM audit.${table}`)).rows[0].count);

beforeAll(() => { db = openTestDb(); });
afterAll(async () => { await db.close(); });
beforeEach(async () => { await db.reset(); });

describe('ingestion into the audit schema', () => {
  it('clean contract: history is persisted and no exception is raised', async () => {
    await db.insertBundle(bundleFor('CT-OK', 0));
    const s = await service().runAll('test');
    expect(s).toMatchObject({ processed: 1, skipped: 0, failed: [] });
    expect(await count('contract')).toBe(1);
    expect(await count('contract_event')).toBe(2); // START + ORIGINAL_END
    expect(await count('measurement')).toBe(1);
    expect(await count('invoice_entry')).toBe(1);
    expect(await count('ledger_entry')).toBe(1);
    expect(await count('audit_exception')).toBe(0);
    expect(await count('manual_review_item')).toBe(0);
  });

  it('an anomaly becomes one exception with evidence and impact', async () => {
    await db.insertBundle(bundleFor('CT-PRICE', 0, { invoices: [inv({ vl_unitario_cobrado: '110.00', vl_total_movimento: '11000.00' })] }));
    await service().runAll('test');
    const rows = (await db.admin.query('SELECT * FROM audit.audit_exception')).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ contract_code: 'CT-PRICE', code: 'PRICE_ABOVE_LPU', status: 'PENDING', active: true, version: 0, natural_key: 'PRICE_ABOVE_LPU|INVOICE_ENTRY|1' });
    expect(Number(rows[0].impact_cents)).toBe(100000);
    expect(rows[0].evidence).toMatchObject({ lpuCents: 10000, chargedCents: 11000 });
  });

  it('REVERSAL is stored negative and the ledger is chronological', async () => {
    await db.insertBundle(bundleFor('CT-REV', 0, {
      invoices: [inv(), inv({ id_lancamento: 2, tp_movimento: 'ESTORNO', dt_emissao_nf: '25/02/2025', qtd_faturada: '10', vl_total_movimento: '1000.00' })],
    }));
    await service().runAll('test');
    const rows = (await db.admin.query('SELECT type, signed_cents FROM audit.invoice_entry ORDER BY source_id')).rows;
    expect(rows.map((r) => [r.type, Number(r.signed_cents)])).toEqual([['INVOICE', 1000000], ['REVERSAL', -100000]]);
    const ledger = (await db.admin.query('SELECT seq, balance_cents FROM audit.ledger_entry ORDER BY seq')).rows;
    expect(ledger.map((l) => Number(l.balance_cents))).toEqual([9000000, 9100000]);
  });

  describe('idempotency', () => {
    it('a second run changes nothing and skips unchanged contracts', async () => {
      await db.insertBundle(bundleFor('CT-A', 0, { invoices: [inv({ vl_unitario_cobrado: '110.00', vl_total_movimento: '11000.00' })] }));
      await db.insertBundle(bundleFor('CT-B', 10));
      const first = await service().runAll('test');
      const before = await Promise.all(['contract_event', 'audit_exception', 'ledger_entry', 'invoice_entry'].map(count));
      const second = await service().runAll('test');
      expect(first.processed).toBe(2);
      expect(second).toMatchObject({ processed: 0, skipped: 2 });
      expect(await Promise.all(['contract_event', 'audit_exception', 'ledger_entry', 'invoice_entry'].map(count))).toEqual(before);
    });

    it('a forced full re-audit does not duplicate rows', async () => {
      await db.insertBundle(bundleFor('CT-A', 0, { invoices: [inv({ vl_unitario_cobrado: '110.00', vl_total_movimento: '11000.00' })] }));
      await service().runAll('test');
      const before = await Promise.all(['contract_event', 'audit_exception', 'ledger_entry', 'invoice_entry', 'price_version', 'measurement'].map(count));
      await db.admin.query("UPDATE audit.contract SET source_hash = 'stale'");
      const again = await service().runAll('test');
      expect(again.processed).toBe(1);
      expect(await Promise.all(['contract_event', 'audit_exception', 'ledger_entry', 'invoice_entry', 'price_version', 'measurement'].map(count))).toEqual(before);
    });
  });

  describe('human decisions are never overwritten', () => {
    it('keeps status, version and decision while refreshing evidence', async () => {
      await db.insertBundle(bundleFor('CT-D', 0, { invoices: [inv({ vl_unitario_cobrado: '110.00', vl_total_movimento: '11000.00' })] }));
      await service().runAll('test');
      await db.admin.query("UPDATE audit.audit_exception SET status = 'CONFIRMED', version = 1");
      await db.admin.query("INSERT INTO audit.exception_decision (exception_id, decision, reason, decided_by) SELECT id, 'CONFIRM', 'ok', 'gestor' FROM audit.audit_exception");
      // the charged price changes in the source: evidence must refresh, decision must stay
      await db.admin.query("UPDATE src.tb_faturas_sap SET vl_unitario_cobrado = 120.00, vl_total_movimento = 12000.00");
      await service().runAll('test');
      const row = (await db.admin.query('SELECT * FROM audit.audit_exception')).rows[0];
      expect(row).toMatchObject({ status: 'CONFIRMED', version: 1, active: true });
      expect(row.evidence).toMatchObject({ chargedCents: 12000 });
      expect(await count('exception_decision')).toBe(1);
    });

    it('an exception no longer detected is deactivated, not deleted, and keeps its decision', async () => {
      await db.insertBundle(bundleFor('CT-D', 0, { invoices: [inv({ vl_unitario_cobrado: '110.00', vl_total_movimento: '11000.00' })] }));
      await service().runAll('test');
      await db.admin.query("UPDATE audit.audit_exception SET status = 'DISMISSED', version = 1");
      await db.admin.query("UPDATE src.tb_faturas_sap SET vl_unitario_cobrado = 100.00, vl_total_movimento = 10000.00");
      await service().runAll('test');
      const row = (await db.admin.query('SELECT status, active FROM audit.audit_exception')).rows[0];
      expect(row).toEqual({ status: 'DISMISSED', active: false });
    });
  });

  it('timeline events that disappear are superseded, never deleted', async () => {
    await db.insertBundle(bundleFor('CT-T', 0, { contract: { ds_obs_juridica: 'Contrato suspenso de 01/03/2025 a 10/03/2025.' } }));
    await service().runAll('test');
    expect((await db.admin.query("SELECT superseded_at FROM audit.contract_event WHERE type = 'SUSPENSION'")).rows[0].superseded_at).toBeNull();
    await db.admin.query("UPDATE src.tb_contratos_mestre SET ds_obs_juridica = 'Contrato suspenso de 05/03/2025 a 15/03/2025.'");
    await service().runAll('test');
    const rows = (await db.admin.query("SELECT effective_date::text AS d, superseded_at IS NOT NULL AS sup FROM audit.contract_event WHERE type = 'SUSPENSION' ORDER BY effective_date")).rows;
    expect(rows).toEqual([{ d: '2025-03-01', sup: true }, { d: '2025-03-05', sup: false }]);
  });

  it('ambiguous text is persisted as a manual review item, not as an event', async () => {
    await db.insertBundle(bundleFor('CT-R', 0, { contract: { ds_obs_juridica: 'Execução suspensa a partir de 01/03/2025 sem previsão de retorno.' } }));
    await service().runAll('test');
    expect(await count('manual_review_item')).toBe(1);
    expect((await db.admin.query('SELECT code, status FROM audit.manual_review_item')).rows[0]).toEqual({ code: 'INCOMPLETE_SUSPENSION_PERIOD', status: 'OPEN' });
    expect(Number((await db.admin.query("SELECT count(*) FROM audit.contract_event WHERE type = 'SUSPENSION'")).rows[0].count)).toBe(0);
  });

  it('documents are stored with a SHA-256 of the text and the parser report', async () => {
    await db.insertBundle(bundleFor('CT-G', 0, { documents: [{ id: 1, type: 'ADITIVO', fileName: 'a.txt', uploadedAt: '05/01/2025', text: 'Aditivo nº 1 com efeitos financeiros a partir de 1º de março de 2025.' }] }));
    await service().runAll('test');
    const d = (await db.admin.query('SELECT * FROM audit.document')).rows[0];
    expect(d.content_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(d.parse_report.reviews[0].code).toBe('UNRECOGNIZED_DATE_TEXT');
  });

  describe('concurrency and atomicity', () => {
    it('parallel ingestions of the same contract serialize on the advisory lock and leave one consistent state', async () => {
      await db.insertBundle(bundleFor('CT-C', 0, { invoices: [inv({ vl_unitario_cobrado: '110.00', vl_total_movimento: '11000.00' })] }));
      const outcomes = await Promise.all(Array.from({ length: 8 }, () => service().ingestContract('CT-C')));
      expect(outcomes.filter((o) => o === 'PROCESSED')).toHaveLength(1);
      expect(outcomes.filter((o) => o === 'SKIPPED_UNCHANGED')).toHaveLength(7);
      expect(await count('contract')).toBe(1);
      expect(await count('audit_exception')).toBe(1);
      expect(await count('ledger_entry')).toBe(1);
    });

    it('a failure AFTER all writes of one contract rolls back that contract completely and spares the others', async () => {
      await db.insertBundle(bundleFor('CT-BAD', 0, { invoices: [inv({ vl_unitario_cobrado: '110.00', vl_total_movimento: '11000.00' })] }));
      await db.insertBundle(bundleFor('CT-GOOD', 10));
      class Failing extends IngestionService {
        protected afterPersist(code: string): void { if (code === 'CT-BAD') throw new Error('boom'); }
      }
      const s = await new Failing(db.prisma, new RuleEngine(defaultRegistry()), TODAY).runAll('test');
      expect(s.failed).toEqual([{ code: 'CT-BAD', error: 'boom' }]);
      expect(s.processed).toBe(1);
      expect((await db.admin.query('SELECT code FROM audit.contract')).rows.map((r) => r.code)).toEqual(['CT-GOOD']);
      // CT-BAD had an exception, events, a ledger and a measurement written before the failure: none may remain
      for (const t of ['audit_exception', 'contract_event', 'ledger_entry', 'invoice_entry', 'price_version']) {
        expect(Number((await db.admin.query(`SELECT count(*) FROM audit.${t} WHERE contract_code = 'CT-BAD'`)).rows[0].count)).toBe(0);
      }
      expect((await db.admin.query('SELECT status, contracts_failed FROM audit.ingestion_run')).rows[0]).toEqual({ status: 'COMPLETED_WITH_ERRORS', contracts_failed: 1 });
    });

    it('records the run and reports source rows that point to unknown contracts', async () => {
      await db.insertBundle(bundleFor('CT-OK', 0));
      await db.admin.query("INSERT INTO src.tb_faturas_sap VALUES (900, 'DX', 'CT-GHOST', NULL, 'FATURA', '01/01/2025', 1, 1, 1)");
      const s = await service().runAll('test');
      expect(s.orphanSourceRows).toEqual({ tb_faturas_sap: ['CT-GHOST'] });
      expect((await db.admin.query('SELECT status, contracts_total FROM audit.ingestion_run')).rows[0]).toEqual({ status: 'COMPLETED', contracts_total: 1 });
    });
  });
});

describe('source immutability: the application role is read-only on "src"', () => {
  it.each([
    ['DELETE', 'DELETE FROM src.tb_faturas_sap'],
    ['UPDATE', "UPDATE src.tb_faturas_sap SET qtd_faturada = 0"],
    ['INSERT', "INSERT INTO src.tb_anexos_ged VALUES (1,'X','T','a','01/01/2025','x')"],
    ['TRUNCATE', 'TRUNCATE src.tb_contratos_mestre'],
    ['DROP', 'DROP TABLE src.tb_medicoes_campo'],
    ['ALTER', 'ALTER TABLE src.tb_itens_lpu_origem ADD COLUMN x int'],
  ])('%s is denied', async (_n, sql) => {
    await db.insertBundle(bundleFor('CT-RO', 0));
    const c = await clientAs(urls.app);
    try {
      await expect(c.query(sql)).rejects.toMatchObject({ code: expect.stringMatching(/^42501$/) });
    } finally { await c.end(); }
    expect(Number((await db.admin.query('SELECT count(*) FROM src.tb_faturas_sap')).rows[0].count)).toBe(1);
  });

  it('can read the source and cannot delete audit history either', async () => {
    await db.insertBundle(bundleFor('CT-RO', 0));
    await service().runAll('test');
    const c = await clientAs(urls.app);
    try {
      expect((await c.query('SELECT count(*) FROM src.tb_contratos_mestre')).rows[0].count).toBe('1');
      await expect(c.query('DELETE FROM audit.contract_event')).rejects.toMatchObject({ code: '42501' });
      await expect(c.query('DELETE FROM audit.audit_log')).rejects.toMatchObject({ code: '42501' });
    } finally { await c.end(); }
  });
});
