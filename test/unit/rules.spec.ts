import { PackRegistry } from '../../src/core/rules/registry';
import { RuleEngine } from '../../src/core/rules/engine';
import { auditContract } from '../../src/core/audit/audit-contract';
import { audit, cleanBundle, codes, inv, lpu, meas, reviewCodes, TODAY } from '../fixtures/builders';

describe('clean contract (control): zero exceptions and zero reviews', () => {
  it.each(['LIMPEZA', 'TELECOM', 'OBRAS'])('category %s', (category) => {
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
    expect(codes(r)).toEqual(['PRECO_ACIMA_DA_LPU']);
    expect(r.findings[0].impactCents).toBe(2000 * 100);
    expect(r.findings[0].evidence).toMatchObject({ lpuCents: 10000, chargedCents: 12000 });
  });
  it('charging the old (lower) price after a readjustment is not an exception', () => {
    const r = audit(cleanBundle({ lpu: readjusted, invoices: [inv({ dt_emissao_nf: '20/04/2025' })] }));
    expect(codes(r)).toEqual([]);
  });
  it('price above LPU', () => {
    const r = audit(cleanBundle({ invoices: [inv({ vl_unitario_cobrado: '110.00', vl_total_movimento: '11000.00' })] }));
    expect(codes(r)).toEqual(['PRECO_ACIMA_DA_LPU']);
  });
  it('no LPU coverage at the execution date', () => {
    const r = audit(cleanBundle({ lpu: [lpu({ dt_inicio_vigencia: '01/06/2025' })] }));
    expect(codes(r)).toEqual(['PRECO_SEM_LPU_VIGENTE']);
  });
  it('total different from qty x unit price', () => {
    const r = audit(cleanBundle({ invoices: [inv({ vl_total_movimento: '10500.00' })] }));
    expect(codes(r)).toEqual(['TOTAL_DIVERGENTE']);
  });
});

describe('suspension in free text', () => {
  const text = 'Contrato suspenso de 01/02/2025 a 28/02/2025 por determinação da contratante.';
  it('service executed during the suspension and billed', () => {
    const r = audit(cleanBundle({ contract: { ds_obs_juridica: text } }));
    expect(codes(r)).toEqual(['EXECUCAO_EM_SUSPENSAO']);
    expect(r.findings[0].impactCents).toBe(1000000);
  });
  it('service executed outside the suspension is fine', () => {
    const r = audit(cleanBundle({ contract: { ds_obs_juridica: text }, measurements: [meas({ dt_execucao_servico: '10/03/2025' })] }));
    expect(codes(r)).toEqual([]);
  });
  it('a suspension stated only in a GED document is also applied', () => {
    const r = audit(cleanBundle({ documents: [{ id: 5, type: 'ADITIVO', text }] }));
    expect(codes(r)).toEqual(['EXECUCAO_EM_SUSPENSAO']);
  });
  it('the same clause in notes and GED does not duplicate the event', () => {
    const r = audit(cleanBundle({ contract: { ds_obs_juridica: text }, documents: [{ id: 5, type: 'ADITIVO', text }] }));
    expect(r.events.filter((e) => e.type === 'SUSPENSAO')).toHaveLength(1);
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
    expect(codes(r)).toEqual(['EXECUCAO_APOS_CORTE_ENCERRAMENTO']);
  });
  it('closure text without an explicit cutoff goes to review and blocks nothing', () => {
    const r = audit(cleanBundle({ contract: { ds_obs_juridica: 'Contrato encerrado antecipadamente em 31/03/2025.' }, measurements: [meas({ dt_execucao_servico: '01/06/2025' })] }));
    expect(codes(r)).toEqual([]);
    expect(reviewCodes(r)).toEqual(['ENCERRAMENTO_SEM_DATA_DE_CORTE']);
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
    expect(codes(r)).toEqual(['PRORROGACAO_SEM_VERBA']);
    expect(r.findings[0]).toMatchObject({ subjectId: '2', impactCents: 100000 });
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
    expect(codes(r)).toEqual(['EXECUCAO_FORA_DE_VIGENCIA']);
  });
  it('balance overrun outside any extension', () => {
    const r = audit(cleanBundle({ contract: { vl_teto_inicial: '5000.00', vl_saldo_calculado: '5000.00' } }));
    expect(codes(r)).toEqual(['SALDO_ESTOURADO']);
    expect(r.findings[0].impactCents).toBe(500000);
  });
  it('ceiling used is the one in force on the invoice ISSUE date (addendum example)', () => {
    const notes = 'Aditivo nº 1 com efeitos a partir de 01/02/2025.';
    const base = { contract: { vl_aditivo_1: '50000.00', ds_obs_juridica: notes, vl_teto_inicial: '100000.00' } };
    const big = { qtd_medida: '1200' };
    const bigInv = { qtd_faturada: '1200', vl_total_movimento: '120000.00' };
    const before = audit(cleanBundle({ ...base, measurements: [meas(big)], invoices: [inv({ ...bigInv, dt_emissao_nf: '20/01/2025' })] }));
    const after = audit(cleanBundle({ ...base, measurements: [meas(big)], invoices: [inv({ ...bigInv, dt_emissao_nf: '20/02/2025' })] }));
    expect(codes(before)).toEqual(['SALDO_ESTOURADO']);
    expect(codes(after)).toEqual([]);
  });
});

describe('reversals', () => {
  it('ESTORNO is stored positive: a partial reversal is fine and frees balance', () => {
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
  it('a reversal never raises a balance exception, even while the balance is still negative', () => {
    const r = audit(cleanBundle({
      contract: { vl_teto_inicial: '5000.00', vl_saldo_calculado: '5000.00' },
      invoices: [inv(), inv({ id_lancamento: 2, nr_doc_miro: 'D1', tp_movimento: 'ESTORNO', dt_emissao_nf: '25/02/2025', qtd_faturada: '10', vl_total_movimento: '1000.00' })],
    }));
    expect(r.findings.filter((f) => f.code === 'SALDO_ESTOURADO').map((f) => f.subjectId)).toEqual(['1']);
  });
  it('reversal larger than the invoice', () => {
    const r = audit(cleanBundle({
      invoices: [inv(), inv({ id_lancamento: 2, nr_doc_miro: 'D1', tp_movimento: 'ESTORNO', dt_emissao_nf: '25/02/2025', qtd_faturada: '120', vl_total_movimento: '12000.00' })],
    }));
    expect(codes(r)).toContain('ESTORNO_MAIOR_QUE_FATURA');
    expect(r.findings.find((f) => f.code === 'ESTORNO_MAIOR_QUE_FATURA')).toMatchObject({ subjectId: 'D1', impactCents: 200000 });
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
    expect(codes(r)).not.toContain('ESTORNO_MAIOR_QUE_FATURA');
  });
});

describe('quantity and linkage', () => {
  it('billed quantity above the measured one (several entries summed)', () => {
    const r = audit(cleanBundle({
      measurements: [meas({ qtd_medida: '100' })],
      invoices: [inv({ qtd_faturada: '60', vl_total_movimento: '6000.00' }), inv({ id_lancamento: 2, qtd_faturada: '60', vl_total_movimento: '6000.00' })],
    }));
    expect(codes(r)).toEqual(['QTD_FATURADA_MAIOR_QUE_MEDIDA']);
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
    expect(codes(r)).toEqual(['FATURA_ANTES_DO_BOLETIM', 'PRECO_ACIMA_DA_LPU']);
  });
  it('NULL ref with approval already done is linked and clean', () => {
    const r = audit(cleanBundle({ invoices: [inv({ id_boletim_ref: null })] }));
    expect(r.findings).toEqual([]);
  });
  it('orphan invoice: NULL ref and no matching bulletin', () => {
    const r = audit(cleanBundle({ measurements: [], invoices: [inv({ id_boletim_ref: null })] }));
    expect(codes(r)).toEqual(['FATURA_ORFA']);
  });
  it('NULL ref is linked by quantity only: a bulletin with another quantity does not match', () => {
    const r = audit(cleanBundle({ invoices: [inv({ id_boletim_ref: null, qtd_faturada: '80', vl_total_movimento: '8000.00' })] }));
    expect(codes(r)).toEqual(['FATURA_ORFA']);
  });
  it('orphan invoice: ref points to a bulletin that does not exist', () => {
    const r = audit(cleanBundle({ invoices: [inv({ id_boletim_ref: 99 })] }));
    expect(codes(r)).toEqual(['FATURA_ORFA']);
  });
  it('ambiguous inference is not presumed: review instead of exception', () => {
    const r = audit(cleanBundle({ measurements: [meas(), meas({ id_boletim: 2 })], invoices: [inv({ id_boletim_ref: null })] }));
    expect(codes(r)).toEqual([]);
    expect(reviewCodes(r)).toEqual(['FATURA_VINCULO_AMBIGUO']);
  });
});

describe('addenda', () => {
  it('above the general limit (50%)', () => {
    const r = audit(cleanBundle({ contract: { vl_aditivo_1: '40000.00', vl_aditivo_2: '20000.00', vl_saldo_calculado: '160000.00' } }));
    expect(codes(r)).toEqual(['ADITIVOS_ACIMA_DO_LIMITE']);
  });
  it('exactly at the limit is fine; the OBRAS pack uses a stricter limit', () => {
    const c = { vl_aditivo_1: '40000.00', vl_saldo_calculado: '140000.00' };
    expect(codes(audit(cleanBundle({ category: 'LIMPEZA', contract: c })))).toEqual([]);
    expect(codes(audit(cleanBundle({ category: 'OBRAS', contract: c })))).toEqual(['ADITIVOS_ACIMA_DO_LIMITE']);
  });
  it('without an effect date: valid since the start, flagged for review, no exception', () => {
    const r = audit(cleanBundle({ contract: { vl_aditivo_1: '20000.00', vl_saldo_calculado: '120000.00' } }));
    expect(r.findings).toEqual([]);
    expect(reviewCodes(r)).toEqual(['ADITIVO_SEM_DATA_EFEITO']);
  });
  it('an approved AI event dates the addendum and clears the review', () => {
    const r = audit(cleanBundle({
      contract: { vl_aditivo_1: '20000.00', vl_saldo_calculado: '100000.00' },
      approvedEvents: [{ type: 'EFEITO_ADITIVO', addendumIndex: 1, startDate: '2025-03-01', endDate: null, quote: 'q', sourceRef: 'ged:1' }],
    }));
    expect(reviewCodes(r)).toEqual([]);
    expect(r.events.find((e) => e.type === 'ADITIVO_VALOR')).toMatchObject({ effectiveDate: '2025-03-01', origin: 'IA_APROVADA' });
  });
});

describe('SLA and category packs', () => {
  const sla = (v: string) => ({ measurements: [meas({ pct_sla_atingido: v })] });
  it('no pack (LIMPEZA): only general rules run', () => {
    const r = audit(cleanBundle({ category: 'LIMPEZA', ...sla('85'), measurements: [meas({ pct_sla_atingido: '85', dt_aprovacao_campo: null })] }));
    expect(codes(r)).toEqual(['SLA_ABAIXO_DA_META']); // no SLA_CRITICO (telecom), no MEDICAO_SEM_APROVACAO (obras)
  });
  it('raw SLA is compared without a deflator in the general rules', () => {
    expect(codes(audit(cleanBundle(sla('98'))))).toEqual([]);
    expect(codes(audit(cleanBundle(sla('97.9'))))).toEqual(['SLA_ABAIXO_DA_META']);
  });
  it('TELECOM applies its deflator and its own critical rule', () => {
    expect(codes(audit(cleanBundle({ category: 'TELECOM', ...sla('98.5') })))).toEqual(['SLA_ABAIXO_DA_META']);
    expect(codes(audit(cleanBundle({ category: 'TELECOM', ...sla('85') })))).toEqual(['SLA_ABAIXO_DA_META', 'SLA_CRITICO']);
  });
  it('OBRAS disables the SLA rule and adds a field-approval rule', () => {
    const r = audit(cleanBundle({ category: 'OBRAS', measurements: [meas({ pct_sla_atingido: '60', dt_aprovacao_campo: null })] }));
    expect(codes(r)).toEqual(['MEDICAO_SEM_APROVACAO_DE_CAMPO']);
  });
  it('a new category is a pack registration: the engine and general rules are untouched', () => {
    const reg = new PackRegistry([{
      category: 'NOVA', params: { slaTargetPct: 90 },
      extraRules: [{ id: 'nova.regra', evaluate: () => [{ code: 'SLA_CRITICO', severity: 'BAIXA', ruleId: 'nova.regra', subjectType: 'CONTRATO', subjectId: 'x', impactCents: null, evidence: {} }] }],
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
    expect(reviewCodes(r)).toEqual(['DATA_INVALIDA']);
  });
  it('ambiguous legal text creates a review and does not change the state', () => {
    const r = audit(cleanBundle({ contract: { ds_obs_juridica: 'Execução suspensa a partir de 01/02/2025 sem previsão de retorno.' } }));
    expect(codes(r)).toEqual([]);
    expect(reviewCodes(r)).toEqual(['SUSPENSAO_PERIODO_INCOMPLETO']);
    expect(r.events.some((e) => e.type === 'SUSPENSAO')).toBe(false);
  });
  it('invalid start date: validity cannot be resolved, so no validity finding', () => {
    const r = audit(cleanBundle({ contract: { dt_inicio_orig: '31/02/2025' } }));
    expect(codes(r)).toEqual([]);
    expect(reviewCodes(r)).toEqual(['DATA_INVALIDA']);
  });
  it('dates after the injected "today" are reviewed', () => {
    const r = audit(cleanBundle({ invoices: [inv({ dt_emissao_nf: '20/02/2027' })] }));
    expect(reviewCodes(r)).toContain('DATA_FUTURA');
  });
  it('declared initial balance different from the computed one is reviewed, not used', () => {
    const r = audit(cleanBundle({ contract: { vl_saldo_calculado: '50000.00' } }));
    expect(reviewCodes(r)).toEqual(['SALDO_INICIAL_DIVERGENTE']);
    expect(r.findings).toEqual([]);
  });
  it('conflicting cutoffs between sources: no cutoff applied, reviewed', () => {
    const r = audit(cleanBundle({
      contract: { ds_obs_juridica: 'Data de corte: 31/03/2025.' },
      documents: [{ id: 1, type: 'TERMO', text: 'Data de corte: 30/04/2025.' }],
      measurements: [meas({ dt_execucao_servico: '01/06/2025' })],
    }));
    expect(reviewCodes(r)).toContain('CORTE_CONFLITANTE');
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
