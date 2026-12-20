import { PackRegistry } from '../../src/core/rules/registry';
import { RuleEngine } from '../../src/core/rules/engine';
import { auditContract } from '../../src/core/audit/audit-contract';
import { audit, cleanBundle, codes, doc, inv, lpu, meas, reviewCodes, TODAY } from '../fixtures/builders';

describe('clean contract (control): zero exceptions and zero reviews', () => {
  it.each(['CLEANING', 'TELECOM', 'WORKS'])('category %s', (category) => {
    const r = audit(cleanBundle({ category }));
    expect(r.findings).toEqual([]);
    expect(r.reviews).toEqual([]);
    expect(r.opening?.diverges).toBe(false);
  });
});

describe('price on the execution date', () => {
  const readjusted = [lpu({ id_seq: 1 }), lpu({ id_seq: 2, vl_unitario: '120.00', dt_inicio_vigencia: '01/02/2025' })];
  it('retroactive readjustment: service executed after the effect date is priced at the new LPU even if invoiced later', () => {
    const r = audit(cleanBundle({ lpu: readjusted, invoices: [inv({ vl_unitario_cobrado: '120.00', vl_total_movimento: '12000.00', dt_emissao_nf: '20/04/2025' })] }));
    expect(codes(r)).toEqual([]);
  });
  it('same readjusted price charged for a service executed BEFORE the effect date is above the LPU', () => {
    const r = audit(cleanBundle({
      lpu: readjusted, measurements: [meas({ dt_execucao_servico: '15/01/2025' })],
      invoices: [inv({ vl_unitario_cobrado: '120.00', vl_total_movimento: '12000.00', dt_emissao_nf: '20/04/2025' })],
    }));
    expect(codes(r)).toEqual(['PRICE_ABOVE_LPU']);
    expect(r.findings[0].impactCents).toBe(2000 * 100);
    expect(r.findings[0].evidence).toMatchObject({ lpuCents: 10000, chargedCents: 12000 });
  });
  it('charging the old (lower) price after a readjustment is not an exception', () => {
    const r = audit(cleanBundle({ lpu: readjusted, invoices: [inv({ dt_emissao_nf: '20/04/2025' })] }));
    expect(codes(r)).toEqual([]);
  });
  it('price above LPU', () => {
    const r = audit(cleanBundle({ invoices: [inv({ vl_unitario_cobrado: '110.00', vl_total_movimento: '11000.00' })] }));
    expect(codes(r)).toEqual(['PRICE_ABOVE_LPU']);
  });
  it('no LPU coverage at the execution date', () => {
    const r = audit(cleanBundle({ lpu: [lpu({ dt_inicio_vigencia: '01/06/2025' })] }));
    expect(codes(r)).toEqual(['NO_LPU_IN_FORCE']);
  });
  it('total different from qty x unit price', () => {
    const r = audit(cleanBundle({ invoices: [inv({ vl_total_movimento: '10500.00' })] }));
    expect(codes(r)).toEqual(['TOTAL_MISMATCH']);
  });
});

describe('suspension in free text', () => {
  const text = 'Contrato suspenso de 01/02/2025 a 28/02/2025 por determinação da contratante.';
  it('service executed during the suspension and billed', () => {
    const r = audit(cleanBundle({ contract: { ds_obs_juridica: text } }));
    expect(codes(r)).toEqual(['EXECUTION_DURING_SUSPENSION']);
    expect(r.findings[0].impactCents).toBe(1000000);
  });
  it('service executed outside the suspension is fine', () => {
    const r = audit(cleanBundle({ contract: { ds_obs_juridica: text }, measurements: [meas({ dt_execucao_servico: '10/03/2025' })] }));
    expect(codes(r)).toEqual([]);
  });
  it('a suspension stated only in a GED document is also applied', () => {
    const r = audit(cleanBundle({ documents: [doc(5, 'ADITIVO', text)] }));
    expect(codes(r)).toEqual(['EXECUTION_DURING_SUSPENSION']);
  });
  it('the same clause in notes and GED does not duplicate the event', () => {
    const r = audit(cleanBundle({ contract: { ds_obs_juridica: text }, documents: [doc(5, 'ADITIVO', text)] }));
    expect(r.events.filter((e) => e.type === 'SUSPENSION')).toHaveLength(1);
  });
});

describe('execution validity is judged on the NET billed (invoices minus reversals)', () => {
  const susp = 'Contrato suspenso de 01/02/2025 a 28/02/2025 por determinação da contratante.';
  const reversal = (id: number, qty: string, total: string) =>
    inv({ id_lancamento: id, tp_movimento: 'ESTORNO', dt_emissao_nf: '25/02/2025', qtd_faturada: qty, vl_total_movimento: total });

  it('an undue invoice during a suspension that was 100% reversed is NOT an exception', () => {
    const r = audit(cleanBundle({ contract: { ds_obs_juridica: susp }, invoices: [inv(), reversal(2, '100', '10000.00')] }));
    expect(codes(r)).toEqual([]);
  });
  it('a partially reversed one is an exception for the NET amount', () => {
    const r = audit(cleanBundle({ contract: { ds_obs_juridica: susp }, invoices: [inv(), reversal(2, '40', '4000.00')] }));
    expect(codes(r)).toEqual(['EXECUTION_DURING_SUSPENSION']);
    expect(r.findings[0].impactCents).toBe(600000); // 10,000.00 - 4,000.00
  });
  it('the same holds after the cutoff and out of term', () => {
    const cut = 'Rescisão amigável com data de corte em 31/01/2025.';
    expect(codes(audit(cleanBundle({ contract: { ds_obs_juridica: cut }, invoices: [inv(), reversal(2, '100', '10000.00')] })))).toEqual([]);
    const out = audit(cleanBundle({ measurements: [meas({ dt_execucao_servico: '10/02/2026' })], invoices: [inv(), reversal(2, '30', '3000.00')] }));
    expect(codes(out)).toEqual(['EXECUTION_OUT_OF_TERM']);
    expect(out.findings[0].impactCents).toBe(700000);
  });
  it('a reversal larger than the invoice is not read as a negative exception (another rule flags it)', () => {
    const r = audit(cleanBundle({ contract: { ds_obs_juridica: susp }, invoices: [inv(), reversal(2, '120', '12000.00')] }));
    expect(codes(r)).toEqual(['REVERSAL_EXCEEDS_INVOICE']);
  });
  it('a reversal of ANOTHER bulletin does not offset this one', () => {
    const r = audit(cleanBundle({
      contract: { ds_obs_juridica: susp },
      measurements: [meas(), meas({ id_boletim: 2, dt_execucao_servico: '10/03/2025' })],
      invoices: [inv(), inv({ id_lancamento: 2, id_boletim_ref: 2, nr_doc_miro: 'D2', dt_emissao_nf: '20/03/2025' }), inv({ id_lancamento: 3, id_boletim_ref: 2, tp_movimento: 'ESTORNO', nr_doc_miro: 'D2', dt_emissao_nf: '25/03/2025' })],
    }));
    expect(codes(r)).toEqual(['EXECUTION_DURING_SUSPENSION']);
    expect(r.findings[0].impactCents).toBe(1000000);
  });
});

describe('early closure with residual billing', () => {
  const closure = 'Encerramento antecipado por acordo. Data de corte: 31/03/2025. Serviços executados até a data de corte poderão ser faturados.';
  it('residual valid: executed before the cutoff, invoiced after it', () => {
    const r = audit(cleanBundle({
      contract: { ds_obs_juridica: closure }, measurements: [meas({ dt_execucao_servico: '20/03/2025' })],
      invoices: [inv({ dt_emissao_nf: '15/05/2025' })],
    }));
    expect(r.findings).toEqual([]);
  });
  it('residual valid on the cutoff day itself', () => {
    const r = audit(cleanBundle({ contract: { ds_obs_juridica: closure }, measurements: [meas({ dt_execucao_servico: '31/03/2025' })] }));
    expect(r.findings).toEqual([]);
  });
  it('residual invalid: executed after the cutoff', () => {
    const r = audit(cleanBundle({
      contract: { ds_obs_juridica: closure }, measurements: [meas({ dt_execucao_servico: '01/04/2025' })],
      invoices: [inv({ dt_emissao_nf: '15/05/2025' })],
    }));
    expect(codes(r)).toEqual(['EXECUTION_AFTER_CUTOFF']);
  });
  it('closure text without an explicit cutoff goes to review and blocks nothing', () => {
    const r = audit(cleanBundle({ contract: { ds_obs_juridica: 'Contrato encerrado antecipadamente em 31/03/2025.' }, measurements: [meas({ dt_execucao_servico: '01/06/2025' })] }));
    expect(codes(r)).toEqual([]);
    expect(reviewCodes(r)).toEqual(['TERMINATION_WITHOUT_CUTOFF']);
  });
});

describe('extension without funds and balance', () => {
  const ext = { dt_fim_orig: '30/06/2025', dt_prorrogacao_fim: '31/12/2025', vl_teto_inicial: '10000.00', vl_saldo_calculado: '10000.00' };
  it('invoice for a service executed in the extension that overruns the ceiling', () => {
    const r = audit(cleanBundle({
      contract: ext,
      measurements: [meas(), meas({ id_boletim: 2, dt_execucao_servico: '10/09/2025', dt_aprovacao_campo: '12/09/2025', qtd_medida: '10' })],
      invoices: [inv(), inv({ id_lancamento: 2, nr_doc_miro: 'D2', id_boletim_ref: 2, dt_emissao_nf: '20/09/2025', qtd_faturada: '10', vl_total_movimento: '1000.00' })],
    }));
    expect(codes(r)).toEqual(['EXTENSION_WITHOUT_FUNDS']);
    expect(r.findings[0]).toMatchObject({ subjectType: 'CONTRACT', subjectId: 'CT-TEST', impactCents: 100000 });
    expect(r.findings[0].evidence).toMatchObject({ breakingEntryId: 2, docNumber: 'D2', executionDate: '2025-09-10' });
  });
  it('service executed in the extension within the remaining balance is fine', () => {
    const r = audit(cleanBundle({
      contract: { ...ext, vl_teto_inicial: '20000.00', vl_saldo_calculado: '20000.00' },
      measurements: [meas(), meas({ id_boletim: 2, dt_execucao_servico: '10/09/2025', dt_aprovacao_campo: '12/09/2025', qtd_medida: '10' })],
      invoices: [inv(), inv({ id_lancamento: 2, nr_doc_miro: 'D2', id_boletim_ref: 2, dt_emissao_nf: '20/09/2025', qtd_faturada: '10', vl_total_movimento: '1000.00' })],
    }));
    expect(r.findings).toEqual([]);
  });
  it('service executed after the extension end is out of term', () => {
    const r = audit(cleanBundle({ contract: ext, measurements: [meas({ dt_execucao_servico: '10/01/2026' })] }));
    expect(codes(r)).toEqual(['EXECUTION_OUT_OF_TERM']);
  });
  it('balance overrun outside any extension', () => {
    const r = audit(cleanBundle({ contract: { vl_teto_inicial: '5000.00', vl_saldo_calculado: '5000.00' } }));
    expect(codes(r)).toEqual(['BALANCE_EXCEEDED']);
    expect(r.findings[0].impactCents).toBe(500000);
  });
  it('ceiling used is the one in force on the invoice ISSUE date (addendum example)', () => {
    const notes = 'Aditivo nº 1 com efeitos a partir de 01/02/2025.';
    const base = { contract: { vl_aditivo_1: '50000.00', ds_obs_juridica: notes, vl_teto_inicial: '100000.00' } };
    const big = { qtd_medida: '1200' };
    const bigInv = { qtd_faturada: '1200', vl_total_movimento: '120000.00' };
    const before = audit(cleanBundle({ ...base, measurements: [meas(big)], invoices: [inv({ ...bigInv, dt_emissao_nf: '20/01/2025' })] }));
    const after = audit(cleanBundle({ ...base, measurements: [meas(big)], invoices: [inv({ ...bigInv, dt_emissao_nf: '20/02/2025' })] }));
    expect(codes(before)).toEqual(['BALANCE_EXCEEDED']);
    expect(codes(after)).toEqual([]);
  });
});

describe('reversals', () => {
  it('REVERSAL is stored positive: a partial reversal is fine and frees balance', () => {
    const r = audit(cleanBundle({
      contract: { vl_teto_inicial: '12000.00', vl_saldo_calculado: '12000.00' },
      measurements: [meas(), meas({ id_boletim: 2, qtd_medida: '30' })],
      invoices: [
        inv(), // 10000
        inv({ id_lancamento: 2, nr_doc_miro: 'D1', tp_movimento: 'ESTORNO', dt_emissao_nf: '25/02/2025', qtd_faturada: '40', vl_total_movimento: '4000.00' }),
        inv({ id_lancamento: 3, nr_doc_miro: 'D2', id_boletim_ref: 2, dt_emissao_nf: '28/02/2025', qtd_faturada: '30', vl_total_movimento: '3000.00' }),
      ],
    }));
    // 10000 - 4000 + 3000 = 9000 <= 12000. Treating the reversal as +4000 would reach 17000 and overrun.
    expect(r.findings).toEqual([]);
    expect(r.ledger.map((e) => e.signedCents)).toEqual([1000000, -400000, 300000]);
  });
  it('a reversal never becomes the breaking entry; impact is the CURRENT excess', () => {
    const r = audit(cleanBundle({
      contract: { vl_teto_inicial: '5000.00', vl_saldo_calculado: '5000.00' },
      invoices: [inv(), inv({ id_lancamento: 2, nr_doc_miro: 'D1', tp_movimento: 'ESTORNO', dt_emissao_nf: '25/02/2025', qtd_faturada: '10', vl_total_movimento: '1000.00' })],
    }));
    const f = r.findings.filter((x) => x.code === 'BALANCE_EXCEEDED');
    expect(f).toHaveLength(1);
    expect(f[0].evidence).toMatchObject({ breakingEntryId: 1, currentBalanceCents: -400000 });
    expect(f[0].impactCents).toBe(400000); // 10000 - 1000 consumed against 5000
  });
  it('several invoices past the ceiling still give ONE exception per contract, pointing at the first to break it', () => {
    const r = audit(cleanBundle({
      contract: { vl_teto_inicial: '15000.00', vl_saldo_calculado: '15000.00' },
      measurements: [meas(), meas({ id_boletim: 2 }), meas({ id_boletim: 3 })],
      invoices: [
        inv(),
        inv({ id_lancamento: 2, nr_doc_miro: 'D2', id_boletim_ref: 2, dt_emissao_nf: '21/02/2025' }),
        inv({ id_lancamento: 3, nr_doc_miro: 'D3', id_boletim_ref: 3, dt_emissao_nf: '22/02/2025' }),
      ],
    }));
    const f = r.findings.filter((x) => x.code === 'BALANCE_EXCEEDED');
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ subjectType: 'CONTRACT', subjectId: 'CT-TEST', impactCents: 1500000 });
    expect(f[0].evidence).toMatchObject({ breakingEntryId: 2, docNumber: 'D2' });
  });
  it('a reversal that restores the balance clears the exception (current state)', () => {
    const r = audit(cleanBundle({
      contract: { vl_teto_inicial: '9000.00', vl_saldo_calculado: '9000.00' },
      invoices: [inv(), inv({ id_lancamento: 2, nr_doc_miro: 'D1', tp_movimento: 'ESTORNO', dt_emissao_nf: '25/02/2025', qtd_faturada: '20', vl_total_movimento: '2000.00' })],
    }));
    expect(codes(r)).toEqual([]);
  });
  it('after a restored balance, a new breach is reported with the new breaking entry', () => {
    const r = audit(cleanBundle({
      contract: { vl_teto_inicial: '9000.00', vl_saldo_calculado: '9000.00' },
      measurements: [meas(), meas({ id_boletim: 2, qtd_medida: '30' })],
      invoices: [
        inv(),
        inv({ id_lancamento: 2, nr_doc_miro: 'D1', tp_movimento: 'ESTORNO', dt_emissao_nf: '25/02/2025', qtd_faturada: '20', vl_total_movimento: '2000.00' }),
        inv({ id_lancamento: 3, nr_doc_miro: 'D2', id_boletim_ref: 2, dt_emissao_nf: '01/03/2025', qtd_faturada: '30', vl_total_movimento: '3000.00' }),
      ],
    }));
    const f = r.findings.find((x) => x.code === 'BALANCE_EXCEEDED')!;
    expect(f.evidence).toMatchObject({ breakingEntryId: 3 });
    expect(f.impactCents).toBe(200000); // 8000 + 3000 consumed against 9000
  });
  it('reversal larger than the invoice', () => {
    const r = audit(cleanBundle({
      invoices: [inv(), inv({ id_lancamento: 2, nr_doc_miro: 'D1', tp_movimento: 'ESTORNO', dt_emissao_nf: '25/02/2025', qtd_faturada: '120', vl_total_movimento: '12000.00' })],
    }));
    expect(codes(r)).toContain('REVERSAL_EXCEEDS_INVOICE');
    expect(r.findings.find((f) => f.code === 'REVERSAL_EXCEEDS_INVOICE')).toMatchObject({ subjectId: 'D1', impactCents: 200000 });
  });
  it('several entries under the same nr_doc_miro are summed', () => {
    const r = audit(cleanBundle({
      measurements: [meas({ qtd_medida: '60' }), meas({ id_boletim: 2, qtd_medida: '40' })],
      invoices: [
        inv({ qtd_faturada: '60', vl_total_movimento: '6000.00' }),
        inv({ id_lancamento: 2, id_boletim_ref: 2, qtd_faturada: '40', vl_total_movimento: '4000.00' }),
        inv({ id_lancamento: 3, tp_movimento: 'ESTORNO', id_boletim_ref: null, dt_emissao_nf: '25/02/2025', qtd_faturada: '100', vl_total_movimento: '10000.00' }),
      ],
    }));
    expect(codes(r)).not.toContain('REVERSAL_EXCEEDS_INVOICE');
  });
});

describe('quantity and linkage', () => {
  it('billed quantity above the measured one (several entries summed)', () => {
    const r = audit(cleanBundle({
      measurements: [meas({ qtd_medida: '100' })],
      invoices: [inv({ qtd_faturada: '60', vl_total_movimento: '6000.00' }), inv({ id_lancamento: 2, qtd_faturada: '60', vl_total_movimento: '6000.00' })],
    }));
    expect(codes(r)).toEqual(['BILLED_QTY_EXCEEDS_MEASURED']);
    expect(r.findings[0].impactCents).toBe(20 * 10000);
  });
  it('a reversal reduces the net billed quantity', () => {
    const r = audit(cleanBundle({
      invoices: [inv({ qtd_faturada: '120', vl_total_movimento: '12000.00' }), inv({ id_lancamento: 2, tp_movimento: 'ESTORNO', dt_emissao_nf: '25/02/2025', qtd_faturada: '20', vl_total_movimento: '2000.00' })],
    }));
    expect(codes(r)).toEqual([]);
  });
  it('invoice before the bulletin (NULL ref): linked by inference, price still checked', () => {
    const r = audit(cleanBundle({
      measurements: [meas({ dt_aprovacao_campo: '05/03/2025' })],
      invoices: [inv({ id_boletim_ref: null, dt_emissao_nf: '20/02/2025', vl_unitario_cobrado: '110.00', vl_total_movimento: '11000.00' })],
    }));
    expect(codes(r)).toEqual(['INVOICE_BEFORE_BULLETIN', 'PRICE_ABOVE_LPU']);
  });
  it('NULL ref with approval already done is linked and clean', () => {
    const r = audit(cleanBundle({ invoices: [inv({ id_boletim_ref: null })] }));
    expect(r.findings).toEqual([]);
  });
  it('orphan invoice: NULL ref and no matching bulletin', () => {
    const r = audit(cleanBundle({ measurements: [], invoices: [inv({ id_boletim_ref: null })] }));
    expect(codes(r)).toEqual(['ORPHAN_INVOICE']);
  });
  it('NULL ref is linked by quantity only: a bulletin with another quantity does not match', () => {
    const r = audit(cleanBundle({ invoices: [inv({ id_boletim_ref: null, qtd_faturada: '80', vl_total_movimento: '8000.00' })] }));
    expect(codes(r)).toEqual(['ORPHAN_INVOICE']);
  });
  it('orphan invoice: ref points to a bulletin that does not exist', () => {
    const r = audit(cleanBundle({ invoices: [inv({ id_boletim_ref: 99 })] }));
    expect(codes(r)).toEqual(['ORPHAN_INVOICE']);
  });
  it('ambiguous inference is not presumed: review instead of exception', () => {
    const r = audit(cleanBundle({ measurements: [meas(), meas({ id_boletim: 2 })], invoices: [inv({ id_boletim_ref: null })] }));
    expect(codes(r)).toEqual([]);
    expect(reviewCodes(r)).toEqual(['AMBIGUOUS_INVOICE_LINK']);
  });
});

describe('addenda', () => {
  it('above the general limit (50%)', () => {
    const r = audit(cleanBundle({ contract: { vl_aditivo_1: '40000.00', vl_aditivo_2: '20000.00', vl_saldo_calculado: '160000.00' } }));
    expect(codes(r)).toEqual(['ADDENDA_ABOVE_LIMIT']);
  });
  it('exactly at the limit is fine; the WORKS pack uses a stricter limit', () => {
    const c = { vl_aditivo_1: '40000.00', vl_saldo_calculado: '140000.00' };
    expect(codes(audit(cleanBundle({ category: 'CLEANING', contract: c })))).toEqual([]);
    expect(codes(audit(cleanBundle({ category: 'WORKS', contract: c })))).toEqual(['ADDENDA_ABOVE_LIMIT']);
  });
  it('without an effect date: valid since the start, flagged for review, no exception', () => {
    const r = audit(cleanBundle({ contract: { vl_aditivo_1: '20000.00', vl_saldo_calculado: '120000.00' } }));
    expect(r.findings).toEqual([]);
    expect(reviewCodes(r)).toEqual(['ADDENDUM_WITHOUT_EFFECT_DATE']);
  });
  it('an approved AI event dates the addendum and clears the review', () => {
    const r = audit(cleanBundle({
      contract: { vl_aditivo_1: '20000.00', vl_saldo_calculado: '100000.00' },
      approvedEvents: [{ type: 'ADDENDUM_EFFECT', addendumIndex: 1, startDate: '2025-03-01', endDate: null, quote: 'q', sourceRef: 'ged:1' }],
    }));
    expect(reviewCodes(r)).toEqual([]);
    expect(r.events.find((e) => e.type === 'VALUE_ADDENDUM')).toMatchObject({ effectiveDate: '2025-03-01', origin: 'AI_APPROVED' });
  });
});

describe('AI-approved events resolve the review they came from', () => {
  const text = 'Aditivo nº 1 com efeitos financeiros a partir de 1º de março de 2025.';
  const base = { contract: { vl_aditivo_1: '20000.00', vl_saldo_calculado: '120000.00' }, documents: [doc(7, 'ADITIVO', text)] };
  it('before approval: both the unreadable text and the undated addendum are pending', () => {
    expect(reviewCodes(audit(cleanBundle(base)))).toEqual(['ADDENDUM_WITHOUT_EFFECT_DATE', 'UNRECOGNIZED_DATE_TEXT']);
  });
  it('after approval of an event from that document: no review is left for it', () => {
    const r = audit(cleanBundle({ ...base, approvedEvents: [{ type: 'ADDENDUM_EFFECT', addendumIndex: 1, startDate: '2025-03-01', endDate: null, quote: '1º de março de 2025', sourceRef: 'ged:7' }] }));
    expect(reviewCodes(r)).toEqual([]);
  });
  it('an approval from another document does not clear it', () => {
    const r = audit(cleanBundle({ ...base, approvedEvents: [{ type: 'ADDENDUM_EFFECT', addendumIndex: 1, startDate: '2025-03-01', endDate: null, quote: 'q', sourceRef: 'ged:99' }] }));
    expect(reviewCodes(r)).toContain('UNRECOGNIZED_DATE_TEXT');
  });
});

describe('SLA and category packs', () => {
  const sla = (v: string) => ({ measurements: [meas({ pct_sla_atingido: v })] });
  it('no pack (CLEANING): only general rules run', () => {
    const r = audit(cleanBundle({ category: 'CLEANING', ...sla('85'), measurements: [meas({ pct_sla_atingido: '85', dt_aprovacao_campo: null })] }));
    expect(codes(r)).toEqual(['SLA_BELOW_TARGET']); // no SLA_CRITICAL (telecom), no MEDICAO_SEM_APROVACAO (obras)
  });
  it('raw SLA is compared without a deflator in the general rules', () => {
    expect(codes(audit(cleanBundle(sla('98'))))).toEqual([]);
    expect(codes(audit(cleanBundle(sla('97.9'))))).toEqual(['SLA_BELOW_TARGET']);
  });
  it('TELECOM applies its deflator and its own critical rule', () => {
    expect(codes(audit(cleanBundle({ category: 'TELECOM', ...sla('98.5') })))).toEqual(['SLA_BELOW_TARGET']);
    expect(codes(audit(cleanBundle({ category: 'TELECOM', ...sla('85') })))).toEqual(['SLA_BELOW_TARGET', 'SLA_CRITICAL']);
  });
  it('WORKS disables the SLA rule and adds a field-approval rule', () => {
    const r = audit(cleanBundle({ category: 'WORKS', measurements: [meas({ pct_sla_atingido: '60', dt_aprovacao_campo: null })] }));
    expect(codes(r)).toEqual(['MEASUREMENT_WITHOUT_FIELD_APPROVAL']);
  });
  it('a new category is a pack registration: the engine and general rules are untouched', () => {
    const reg = new PackRegistry([{
      category: 'NOVA', params: { slaTargetPct: 90 },
      extraRules: [{ id: 'nova.regra', evaluate: () => [{ code: 'SLA_CRITICAL', severity: 'LOW', ruleId: 'nova.regra', subjectType: 'CONTRACT', subjectId: 'x', impactCents: null, evidence: {} }] }],
    }]);
    const r = auditContract(cleanBundle({ category: 'NOVA', ...sla('92') }), new RuleEngine(reg), TODAY);
    expect(r.findings.map((f) => f.ruleId)).toEqual(['nova.regra']); // 92 >= 90 so no general SLA finding
    expect(() => reg.register({ category: 'NOVA' })).toThrow();
  });
});

describe('dirty data goes to review, never to a guess', () => {
  it('invalid execution date (31/02): review, no date-based finding, qty rule still runs', () => {
    const r = audit(cleanBundle({
      contract: { ds_obs_juridica: 'Contrato suspenso de 01/02/2025 a 28/02/2025.' },
      measurements: [meas({ dt_execucao_servico: '31/02/2025' })],
    }));
    expect(codes(r)).toEqual([]);
    expect(reviewCodes(r)).toEqual(['INVALID_DATE']);
  });
  it('ambiguous legal text creates a review and does not change the state', () => {
    const r = audit(cleanBundle({ contract: { ds_obs_juridica: 'Execução suspensa a partir de 01/02/2025 sem previsão de retorno.' } }));
    expect(codes(r)).toEqual([]);
    expect(reviewCodes(r)).toEqual(['INCOMPLETE_SUSPENSION_PERIOD']);
    expect(r.events.some((e) => e.type === 'SUSPENSION')).toBe(false);
  });
  it('invalid start date: validity cannot be resolved, so no validity finding', () => {
    const r = audit(cleanBundle({ contract: { dt_inicio_orig: '31/02/2025' } }));
    expect(codes(r)).toEqual([]);
    expect(reviewCodes(r)).toEqual(['INVALID_DATE']);
  });
  it('dates after the injected "today" are reviewed', () => {
    const r = audit(cleanBundle({ invoices: [inv({ dt_emissao_nf: '20/02/2027' })] }));
    expect(reviewCodes(r)).toContain('FUTURE_DATE');
  });
  it('declared initial balance different from the computed one is reviewed, not used', () => {
    const r = audit(cleanBundle({ contract: { vl_saldo_calculado: '50000.00' } }));
    expect(reviewCodes(r)).toEqual(['OPENING_BALANCE_MISMATCH']);
    expect(r.findings).toEqual([]);
  });
  it('conflicting cutoffs between sources: no cutoff applied, reviewed', () => {
    const r = audit(cleanBundle({
      contract: { ds_obs_juridica: 'Data de corte: 31/03/2025.' },
      documents: [doc(1, 'TERMO', 'Data de corte: 30/04/2025.')],
      measurements: [meas({ dt_execucao_servico: '01/06/2025' })],
    }));
    expect(reviewCodes(r)).toContain('CONFLICTING_CUTOFF');
    expect(codes(r)).toEqual([]);
  });
});

describe('determinism', () => {
  it('same input twice gives the same result, regardless of row order', () => {
    const b = cleanBundle({
      measurements: [meas(), meas({ id_boletim: 2, qtd_medida: '50' })],
      invoices: [inv(), inv({ id_lancamento: 2, id_boletim_ref: 2, nr_doc_miro: 'D2', qtd_faturada: '70', vl_unitario_cobrado: '110.00', vl_total_movimento: '7700.00' })],
    });
    const a = audit(b);
    const shuffled = audit({ ...b, invoices: [...b.invoices].reverse(), measurements: [...b.measurements].reverse() });
    expect(shuffled.findings).toEqual(a.findings);
    expect(audit(b)).toEqual(a);
  });
});
