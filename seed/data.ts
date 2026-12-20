import { ContractBundle, GedDocument } from '../src/core/audit/audit-contract';
import { multiplyCents } from '../src/core/money/money';
import { RawInvoiceRow, RawLpuRow, RawMeasurementRow } from '../src/core/normalize/rows';
import { SeedContract } from './types';

// Deterministic seed: no randomness, no clock. Every contract is designed around one edge case.
// Source ids are globally unique (the source tables have single-column primary keys): contract N owns N*100+.

const money = (cents: number): string => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
const cents = (reais: number): number => Math.round(reais * 100);

const lpu = (id: number, item: string, price: number, from: string, to: string | null = null, addendum: number | null = null): RawLpuRow => ({
  id_seq: id, cd_item_servico: item, vl_unitario: money(cents(price)), dt_inicio_vigencia: from, dt_fim_vigencia: to, nr_aditivo_origem: addendum,
});

const meas = (id: number, item: string, exec: string | null, approval: string | null, qty: number, sla: number | null): RawMeasurementRow => ({
  id_boletim: id, cd_item_servico: item, dt_execucao_servico: exec, dt_aprovacao_campo: approval, qtd_medida: String(qty),
  pct_sla_atingido: sla === null ? null : sla.toFixed(2),
});

/** Total is always quantity x unit price, rounded to the cent, unless the case needs a different one. */
const inv = (
  id: number, doc: string, ref: number | null, type: 'FATURA' | 'ESTORNO', issue: string, qty: number, unit: number,
): RawInvoiceRow => ({
  id_lancamento: id, nr_doc_miro: doc, id_boletim_ref: ref, tp_movimento: type, dt_emissao_nf: issue, qtd_faturada: String(qty),
  vl_unitario_cobrado: money(cents(unit)), vl_total_movimento: money(multiplyCents(cents(unit), qty)),
});

const ged = (id: number, type: string, file: string, upload: string, text: string): GedDocument => ({ id, type, fileName: file, uploadedAt: upload, text });

interface Header {
  code: string; category: string; regional: string; vendor: string; object: string;
  start: string; end: string; extension?: string; ceiling: number; add1?: number; add2?: number; declaredBalance?: number; notes?: string | null;
}

const fmt = (reais: number) => reais.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The original contract instrument: realistic boilerplate, including conditional clauses the parser must ignore. */
const originalContract = (h: Header, id: number): GedDocument =>
  ged(id, 'CONTRATO_ORIGINAL', `${h.code}_contrato_original.txt`, h.start, [
    `CONTRATO DE PRESTAÇÃO DE SERVIÇOS Nº ${h.code}`,
    `CONTRATANTE: Companhia de Serviços Integrados S.A., Regional ${h.regional}.`,
    `CONTRATADA: ${h.vendor}.`,
    `CLÁUSULA 1ª — DO OBJETO. ${h.object}`,
    `CLÁUSULA 2ª — DO PRAZO. O prazo de vigência é de ${h.start} a ${h.end}, contado da data de assinatura.`,
    `CLÁUSULA 3ª — DO VALOR. O valor global estimado é de R$ ${fmt(h.ceiling)}, medido por preços unitários da Lista de Preços Unitários (LPU) anexa.`,
    'CLÁUSULA 4ª — DA SUSPENSÃO. A CONTRATANTE poderá suspender a execução dos serviços, mediante notificação prévia à CONTRATADA.',
    'CLÁUSULA 5ª — DA RESCISÃO. O contrato poderá ser rescindido por qualquer das partes, mediante aviso com 30 dias de antecedência.',
    'CLÁUSULA 6ª — DO FATURAMENTO. As notas fiscais serão emitidas após a aprovação do boletim de medição pela fiscalização.',
  ].join('\n'));

function bundle(h: Header, parts: {
  lpu: RawLpuRow[]; measurements: RawMeasurementRow[]; invoices: RawInvoiceRow[]; documents?: GedDocument[];
}, withOriginal = true): ContractBundle {
  const n = Number(h.code.slice(3)) * 100;
  const docs = [...(withOriginal ? [originalContract(h, n + 1)] : []), ...(parts.documents ?? [])];
  const addenda = (h.add1 ?? 0) + (h.add2 ?? 0);
  return {
    contract: {
      cd_contrato: h.code, cd_categoria: h.category, cd_regional: h.regional,
      dt_inicio_orig: h.start, dt_fim_orig: h.end, dt_prorrogacao_fim: h.extension ?? null,
      vl_teto_inicial: money(cents(h.ceiling)),
      vl_aditivo_1: h.add1 === undefined ? null : money(cents(h.add1)),
      vl_aditivo_2: h.add2 === undefined ? null : money(cents(h.add2)),
      vl_saldo_calculado: money(cents(h.declaredBalance ?? h.ceiling + addenda)),
      ds_obs_juridica: h.notes ?? null,
    },
    lpu: parts.lpu, measurements: parts.measurements, invoices: parts.invoices, documents: docs, approvedEvents: [],
  };
}

const TELECOM_LPU = (n: number): RawLpuRow[] => [
  lpu(n + 1, 'FIB-INSTAL', 1500, '01/01/2025'),
  lpu(n + 2, 'MANUT-LINK', 320, '01/01/2025'),
];
const WORKS_LPU = (n: number, from: string): RawLpuRow[] => [
  lpu(n + 1, 'ALVEN-M2', 85, from),
  lpu(n + 2, 'CONCR-M3', 540, from),
];
const CLEANING_LPU = (n: number, from: string): RawLpuRow[] => [
  lpu(n + 1, 'LIMP-M2', 4.2, from),
  lpu(n + 2, 'JARD-H', 58, from),
];

export const SEED: SeedContract[] = [];

// CT-001 — clean control: must raise nothing, not even a review. Includes a document with several entries
// (nr_doc_miro repeats), conditional boilerplate clauses and raw SLA above target even after the TELECOM deflator.
{
  const h: Header = { code: 'CT-001', category: 'TELECOM', regional: 'SUL', vendor: 'Redes Atlântico Telecom Ltda.', object: 'Instalação de fibra óptica e manutenção preventiva de enlaces.', start: '01/01/2025', end: '31/12/2025', ceiling: 500000, notes: 'Contrato sem aditivos, suspensões ou encerramento.' };
  SEED.push({
    title: 'Contrato limpo de controle',
    edgeCases: ['clean-control'], traps: ['text-dates', 'multiple-entries-per-doc', 'raw-sla', 'initial-balance-only'],
    expected: { findings: [], reviews: [] },
    bundle: bundle(h, {
      lpu: TELECOM_LPU(100),
      measurements: [
        meas(101, 'FIB-INSTAL', '14/02/2025', '17/02/2025', 40, 99.5),
        meas(102, 'MANUT-LINK', '20/03/2025', '24/03/2025', 150, 99.2),
        meas(103, 'FIB-INSTAL', '12/05/2025', '15/05/2025', 60, 100),
      ],
      invoices: [
        inv(101, '4500010101', 101, 'FATURA', '28/02/2025', 40, 1500),
        inv(102, '4500010102', 102, 'FATURA', '05/04/2025', 150, 320),
        inv(103, '4500010102', 103, 'FATURA', '05/04/2025', 60, 1500), // same nr_doc_miro as the previous entry
      ],
    }),
  });
}

// CT-002 — retroactive readjustment: the new LPU row starts on 01/03 but the old row keeps a NULL end date.
{
  const h: Header = { code: 'CT-002', category: 'TELECOM', regional: 'SUDESTE', vendor: 'Conecta Sudeste Engenharia de Redes S.A.', object: 'Instalação de fibra óptica e manutenção de enlaces.', start: '01/01/2025', end: '31/12/2025', ceiling: 400000 };
  SEED.push({
    title: 'Reajuste retroativo de LPU',
    edgeCases: ['retroactive-readjustment', 'price-above-lpu'], traps: ['lpu-open-ended-end-date', 'text-dates'],
    expected: { findings: ['PRICE_ABOVE_LPU'], reviews: [] },
    bundle: bundle(h, {
      lpu: [
        lpu(201, 'FIB-INSTAL', 1500, '01/01/2025'), // dt_fim_vigencia stays NULL after the readjustment below
        lpu(202, 'FIB-INSTAL', 1650, '01/03/2025', null, 1),
        lpu(203, 'MANUT-LINK', 320, '01/01/2025'),
      ],
      measurements: [
        meas(201, 'FIB-INSTAL', '18/02/2025', '20/02/2025', 20, 99.5), // before the readjustment: old price applies
        meas(202, 'FIB-INSTAL', '12/03/2025', '14/03/2025', 20, 99.5), // after: new price applies, even if invoiced later
        meas(203, 'FIB-INSTAL', '22/02/2025', '24/02/2025', 10, 99.5), // before, but invoiced at the NEW price: above LPU
        meas(204, 'FIB-INSTAL', '25/03/2025', '27/03/2025', 10, 99.5), // after, invoiced at the OLD price: below LPU, fine
      ],
      invoices: [
        inv(201, '4500020101', 201, 'FATURA', '28/02/2025', 20, 1500),
        inv(202, '4500020102', 202, 'FATURA', '20/05/2025', 20, 1650),
        inv(203, '4500020103', 203, 'FATURA', '20/05/2025', 10, 1650),
        inv(204, '4500020104', 204, 'FATURA', '30/04/2025', 10, 1500),
      ],
      documents: [ged(202, 'ADITIVO', 'CT-002_termo_aditivo_1.txt', '15/05/2025', [
        'TERMO ADITIVO Nº 1 AO CONTRATO CT-002',
        'As partes resolvem reajustar os preços unitários do item FIB-INSTAL da LPU, com data-base em 01/03/2025 e efeitos retroativos a essa data.',
        'Permanecem inalteradas as demais cláusulas do contrato original.',
      ].join('\n'))],
    }),
  });
}

// CT-003 — suspension that exists only in free text (and is repeated in a GED order, which must not duplicate the event).
{
  const h: Header = { code: 'CT-003', category: 'WORKS', regional: 'SUDESTE', vendor: 'Construtora Horizonte Ltda.', object: 'Execução de alvenaria e concretagem em edificação administrativa.', start: '01/02/2025', end: '31/12/2025', ceiling: 800000, notes: 'Execução suspensa de 10/05/2025 a 30/06/2025 em razão de embargo da obra pela fiscalização municipal.' };
  SEED.push({
    title: 'Suspensão registrada só em texto livre',
    edgeCases: ['suspension-free-text'], traps: ['suspension-only-in-free-text', 'text-dates'],
    expected: { findings: ['EXECUTION_DURING_SUSPENSION'], reviews: [] },
    bundle: bundle(h, {
      lpu: WORKS_LPU(300, '01/02/2025'),
      measurements: [
        meas(301, 'ALVEN-M2', '15/04/2025', '17/04/2025', 500, null),
        meas(302, 'ALVEN-M2', '20/05/2025', '22/05/2025', 300, null), // executed during the suspension
        meas(303, 'CONCR-M3', '15/07/2025', '16/07/2025', 40, null),
      ],
      invoices: [
        inv(301, '4500030101', 301, 'FATURA', '30/04/2025', 500, 85),
        inv(302, '4500030102', 302, 'FATURA', '10/06/2025', 300, 85),
        inv(303, '4500030103', 303, 'FATURA', '31/07/2025', 40, 540),
      ],
      documents: [ged(302, 'ORDEM_DE_SERVICO', 'CT-003_ordem_suspensao.txt', '12/05/2025', [
        'ORDEM DE SUSPENSÃO DOS SERVIÇOS',
        'Em atendimento ao embargo expedido pela fiscalização municipal, a execução dos serviços fica suspensa de 10/05/2025 a 30/06/2025.',
        'A retomada dependerá da liberação formal do órgão.',
      ].join('\n'))],
    }),
  });
}

// CT-004 — early termination, VALID residual: executed up to the cutoff, invoiced after it.
{
  const h: Header = { code: 'CT-004', category: 'CLEANING', regional: 'SUL', vendor: 'Brilho Serviços de Conservação Ltda.', object: 'Limpeza e conservação de áreas administrativas e jardinagem.', start: '01/03/2025', end: '28/02/2026', ceiling: 240000 };
  SEED.push({
    title: 'Encerramento antecipado com residual válido',
    edgeCases: ['termination-valid-residual'], traps: ['termination-cutoff-only-in-text', 'text-dates'],
    expected: { findings: [], reviews: [] },
    bundle: bundle(h, {
      lpu: CLEANING_LPU(400, '01/03/2025'),
      measurements: [
        meas(401, 'LIMP-M2', '15/06/2025', '18/06/2025', 10000, 99),
        meas(402, 'LIMP-M2', '25/07/2025', '28/07/2025', 8000, 98.5), // before the cutoff, invoiced after it: valid residual
      ],
      invoices: [
        inv(401, '4500040101', 401, 'FATURA', '30/06/2025', 10000, 4.2),
        inv(402, '4500040102', 402, 'FATURA', '20/08/2025', 8000, 4.2),
      ],
      documents: [ged(402, 'TERMO_ENCERRAMENTO', 'CT-004_termo_encerramento.txt', '05/08/2025', [
        'TERMO DE ENCERRAMENTO ANTECIPADO DO CONTRATO CT-004',
        'As partes acordam o encerramento antecipado do contrato. Data de corte: 31/07/2025.',
        'Os serviços executados até a data de corte e ainda não faturados poderão ser faturados em até 60 dias.',
      ].join('\n'))],
    }),
  });
}

// CT-005 — early termination, INVALID residual: part of the billed service was executed after the cutoff.
{
  const h: Header = { code: 'CT-005', category: 'CLEANING', regional: 'SUDESTE', vendor: 'Asseio Brasil Facilities S.A.', object: 'Limpeza e conservação de instalações operacionais.', start: '01/03/2025', end: '28/02/2026', ceiling: 240000, notes: 'Encerramento antecipado por acordo entre as partes. Data de corte: 31/07/2025.' };
  SEED.push({
    title: 'Encerramento antecipado com residual inválido',
    edgeCases: ['termination-valid-residual', 'termination-invalid-residual'], traps: ['termination-cutoff-only-in-text', 'text-dates'],
    expected: { findings: ['EXECUTION_AFTER_CUTOFF'], reviews: [] },
    bundle: bundle(h, {
      lpu: CLEANING_LPU(500, '01/03/2025'),
      measurements: [
        meas(501, 'LIMP-M2', '20/07/2025', '22/07/2025', 7000, 99), // valid residual
        meas(502, 'LIMP-M2', '05/08/2025', '07/08/2025', 6000, 99), // after the cutoff: not billable
      ],
      invoices: [
        inv(501, '4500050101', 501, 'FATURA', '25/08/2025', 7000, 4.2),
        inv(502, '4500050102', 502, 'FATURA', '25/08/2025', 6000, 4.2),
      ],
    }),
  });
}

// CT-006 — term extended without new funds: the ceiling runs out and a service executed in the extension breaks it.
{
  const h: Header = { code: 'CT-006', category: 'TELECOM', regional: 'SUL', vendor: 'Redes Atlântico Telecom Ltda.', object: 'Manutenção de enlaces de dados e instalação de fibra óptica.', start: '01/01/2025', end: '30/06/2025', extension: '31/12/2025', ceiling: 100000 };
  SEED.push({
    title: 'Prorrogação sem verba',
    edgeCases: ['extension-without-funds'], traps: ['text-dates', 'initial-balance-only'],
    expected: { findings: ['EXTENSION_WITHOUT_FUNDS'], reviews: [] },
    bundle: bundle(h, {
      lpu: TELECOM_LPU(600),
      measurements: [
        meas(601, 'FIB-INSTAL', '10/02/2025', '12/02/2025', 40, 99.5),
        meas(602, 'MANUT-LINK', '15/05/2025', '18/05/2025', 100, 99.5),
        meas(603, 'MANUT-LINK', '12/09/2025', '15/09/2025', 50, 99.5), // executed in the extension
      ],
      invoices: [
        inv(601, '4500060101', 601, 'FATURA', '28/02/2025', 40, 1500),
        inv(602, '4500060102', 602, 'FATURA', '30/05/2025', 100, 320),
        inv(603, '4500060103', 603, 'FATURA', '30/09/2025', 50, 320),
      ],
      documents: [ged(602, 'ADITIVO', 'CT-006_termo_aditivo_1.txt', '20/06/2025', [
        'TERMO ADITIVO Nº 1 AO CONTRATO CT-006',
        'Fica prorrogado o prazo de vigência do contrato até 31/12/2025, sem acréscimo de valor.',
        'Permanece inalterado o valor global do contrato.',
      ].join('\n'))],
    }),
  });
}

// CT-007 — partial reversal (stored positive): net balance fits the ceiling, treating it as +value would overrun.
{
  const h: Header = { code: 'CT-007', category: 'WORKS', regional: 'SUL', vendor: 'Terraplena Obras Civis Ltda.', object: 'Concretagem de fundações e estruturas.', start: '01/01/2025', end: '31/12/2025', ceiling: 100000 };
  SEED.push({
    title: 'Estorno parcial',
    edgeCases: ['reversal-partial'], traps: ['reversal-stored-positive', 'text-dates'],
    expected: { findings: [], reviews: [] },
    bundle: bundle(h, {
      lpu: WORKS_LPU(700, '01/01/2025'),
      measurements: [
        meas(701, 'CONCR-M3', '10/02/2025', '12/02/2025', 100, null),
        meas(702, 'CONCR-M3', '20/04/2025', '22/04/2025', 100, null),
      ],
      invoices: [
        inv(701, '4500070101', 701, 'FATURA', '28/02/2025', 100, 540),
        inv(702, '4500070101', null, 'ESTORNO', '27/03/2025', 40, 540), // R$ 21.600,00 stored as a POSITIVE value
        inv(703, '4500070102', 702, 'FATURA', '30/04/2025', 100, 540),
      ],
    }),
  });
}

// CT-008 — reversal larger than the invoiced amount of the document (document with several entries).
{
  const h: Header = { code: 'CT-008', category: 'CLEANING', regional: 'SUL', vendor: 'Asseio Brasil Facilities S.A.', object: 'Limpeza e conservação de áreas administrativas.', start: '01/01/2025', end: '31/12/2025', ceiling: 200000 };
  SEED.push({
    title: 'Estorno maior que a fatura',
    edgeCases: ['reversal-exceeds-invoice'], traps: ['reversal-stored-positive', 'multiple-entries-per-doc', 'text-dates'],
    expected: { findings: ['REVERSAL_EXCEEDS_INVOICE'], reviews: [] },
    bundle: bundle(h, {
      lpu: CLEANING_LPU(800, '01/01/2025'),
      measurements: [
        meas(801, 'LIMP-M2', '10/03/2025', '12/03/2025', 5000, 99),
        meas(802, 'LIMP-M2', '11/03/2025', '13/03/2025', 3000, 99),
      ],
      invoices: [
        inv(801, '4500080101', 801, 'FATURA', '31/03/2025', 5000, 4.2),
        inv(802, '4500080101', 802, 'FATURA', '31/03/2025', 3000, 4.2),
        inv(803, '4500080101', null, 'ESTORNO', '15/04/2025', 9500, 4.2), // R$ 39.900,00 against R$ 33.600,00 invoiced
      ],
    }),
  });
}

// CT-009 — balance exceeded: the third invoice breaks the ceiling.
{
  const h: Header = { code: 'CT-009', category: 'TELECOM', regional: 'SUDESTE', vendor: 'Conecta Sudeste Engenharia de Redes S.A.', object: 'Instalação de fibra óptica e manutenção de enlaces.', start: '01/01/2025', end: '31/12/2025', ceiling: 120000 };
  SEED.push({
    title: 'Saldo estourado',
    edgeCases: ['balance-exceeded'], traps: ['initial-balance-only', 'text-dates'],
    expected: { findings: ['BALANCE_EXCEEDED'], reviews: [] },
    bundle: bundle(h, {
      lpu: TELECOM_LPU(900),
      measurements: [
        meas(901, 'FIB-INSTAL', '10/02/2025', '12/02/2025', 40, 99.5),
        meas(902, 'FIB-INSTAL', '12/03/2025', '14/03/2025', 30, 99.5),
        meas(903, 'MANUT-LINK', '15/04/2025', '17/04/2025', 80, 99.5),
      ],
      invoices: [
        inv(901, '4500090101', 901, 'FATURA', '28/02/2025', 40, 1500),
        inv(902, '4500090102', 902, 'FATURA', '31/03/2025', 30, 1500),
        inv(903, '4500090103', 903, 'FATURA', '30/04/2025', 80, 320),
      ],
    }),
  });
}

// CT-010 — invoice issued before the bulletin existed (NULL reference), bulletin approved later.
{
  const h: Header = { code: 'CT-010', category: 'CLEANING', regional: 'SUL', vendor: 'Brilho Serviços de Conservação Ltda.', object: 'Limpeza e conservação de áreas administrativas.', start: '01/01/2025', end: '31/12/2025', ceiling: 200000 };
  SEED.push({
    title: 'Fatura antes do boletim',
    edgeCases: ['invoice-before-bulletin'], traps: ['null-bulletin-ref', 'text-dates'],
    expected: { findings: ['INVOICE_BEFORE_BULLETIN'], reviews: [] },
    bundle: bundle(h, {
      lpu: CLEANING_LPU(1000, '01/01/2025'),
      measurements: [
        meas(1001, 'LIMP-M2', '10/04/2025', '20/04/2025', 6000, 99),
        meas(1002, 'LIMP-M2', '10/05/2025', '12/05/2025', 4000, 99),
      ],
      invoices: [
        inv(1001, '4500100101', null, 'FATURA', '15/04/2025', 6000, 4.2), // issued 5 days before the bulletin was approved
        inv(1002, '4500100102', 1002, 'FATURA', '20/05/2025', 4000, 4.2),
      ],
    }),
  });
}

// CT-011 — orphan invoices: NULL reference with no bulletin to match, and a reference to a bulletin that does not exist.
{
  const h: Header = { code: 'CT-011', category: 'WORKS', regional: 'SUDESTE', vendor: 'Construtora Horizonte Ltda.', object: 'Execução de alvenaria.', start: '01/01/2025', end: '31/12/2025', ceiling: 300000 };
  SEED.push({
    title: 'Fatura órfã',
    edgeCases: ['orphan-invoice'], traps: ['null-bulletin-ref', 'text-dates'],
    expected: { findings: ['ORPHAN_INVOICE', 'ORPHAN_INVOICE'], reviews: [] },
    bundle: bundle(h, {
      lpu: WORKS_LPU(1100, '01/01/2025'),
      measurements: [meas(1101, 'ALVEN-M2', '10/04/2025', '12/04/2025', 200, null)],
      invoices: [
        inv(1101, '4500110101', 1101, 'FATURA', '30/04/2025', 200, 85),
        inv(1102, '4500110102', null, 'FATURA', '15/05/2025', 350, 85),
        inv(1103, '4500110103', 9999, 'FATURA', '16/05/2025', 100, 85),
      ],
    }),
  });
}

// CT-012 — addenda above the category limit; the addenda sit in fixed columns with no effect date.
{
  const h: Header = { code: 'CT-012', category: 'WORKS', regional: 'SUL', vendor: 'Terraplena Obras Civis Ltda.', object: 'Execução de alvenaria e concretagem.', start: '01/01/2025', end: '31/12/2025', ceiling: 500000, add1: 75000, add2: 75000, notes: 'Aditivos nº 1 e nº 2 firmados em 15/03/2025 e 20/08/2025.' };
  SEED.push({
    title: 'Aditivos acima do limite',
    edgeCases: ['addenda-above-limit'], traps: ['fixed-addendum-columns', 'text-dates', 'initial-balance-only'],
    expected: { findings: ['ADDENDA_ABOVE_LIMIT'], reviews: ['ADDENDUM_WITHOUT_EFFECT_DATE', 'ADDENDUM_WITHOUT_EFFECT_DATE'] },
    bundle: bundle(h, {
      lpu: WORKS_LPU(1200, '01/01/2025'),
      measurements: [meas(1201, 'ALVEN-M2', '10/04/2025', '12/04/2025', 400, null)],
      invoices: [inv(1201, '4500120101', 1201, 'FATURA', '30/04/2025', 400, 85)],
    }),
  });
}

// CT-013 — SLA below target: raw SLA with no deflators, one of them critical for TELECOM.
{
  const h: Header = { code: 'CT-013', category: 'TELECOM', regional: 'SUDESTE', vendor: 'Redes Atlântico Telecom Ltda.', object: 'Manutenção de enlaces de dados.', start: '01/01/2025', end: '31/12/2025', ceiling: 200000 };
  SEED.push({
    title: 'SLA abaixo da meta',
    edgeCases: ['sla-below-target'], traps: ['raw-sla', 'text-dates'],
    expected: { findings: ['SLA_BELOW_TARGET', 'SLA_BELOW_TARGET', 'SLA_CRITICAL'], reviews: [] },
    bundle: bundle(h, {
      lpu: TELECOM_LPU(1300),
      measurements: [
        meas(1301, 'MANUT-LINK', '10/02/2025', '12/02/2025', 100, 98.5), // 98.5 raw -> 97.5 after the 1 p.p. deflator
        meas(1302, 'MANUT-LINK', '10/03/2025', '12/03/2025', 100, 88),
        meas(1303, 'MANUT-LINK', '10/04/2025', '12/04/2025', 100, 99.5),
      ],
      invoices: [
        inv(1301, '4500130101', 1301, 'FATURA', '28/02/2025', 100, 320),
        inv(1302, '4500130102', 1302, 'FATURA', '31/03/2025', 100, 320),
        inv(1303, '4500130103', 1303, 'FATURA', '30/04/2025', 100, 320),
      ],
    }),
  });
}

// CT-014 — ambiguous legal text: open-ended suspension in the notes, closure with no cutoff in a GED document.
{
  const h: Header = { code: 'CT-014', category: 'CLEANING', regional: 'SUL', vendor: 'Brilho Serviços de Conservação Ltda.', object: 'Limpeza e conservação de áreas administrativas.', start: '01/01/2025', end: '31/12/2025', ceiling: 200000, notes: 'Execução suspensa a partir de 12/06/2025 sem previsão de retorno.' };
  SEED.push({
    title: 'Texto jurídico ambíguo',
    edgeCases: ['ambiguous-text'], traps: ['suspension-only-in-free-text', 'termination-cutoff-only-in-text', 'text-dates'],
    expected: { findings: [], reviews: ['INCOMPLETE_SUSPENSION_PERIOD', 'TERMINATION_WITHOUT_CUTOFF'] },
    bundle: bundle(h, {
      lpu: CLEANING_LPU(1400, '01/01/2025'),
      measurements: [
        meas(1401, 'LIMP-M2', '05/06/2025', '07/06/2025', 5000, 99),
        meas(1402, 'LIMP-M2', '20/06/2025', '22/06/2025', 3000, 99), // inside the open-ended suspension: NOT presumed, goes to review
      ],
      invoices: [
        inv(1401, '4500140101', 1401, 'FATURA', '30/06/2025', 5000, 4.2),
        inv(1402, '4500140102', 1402, 'FATURA', '10/07/2025', 3000, 4.2),
      ],
      documents: [ged(1402, 'COMUNICADO', 'CT-014_comunicado_encerramento.txt', '02/10/2025', [
        'COMUNICADO DA CONTRATANTE',
        'Comunicamos o encerramento do contrato em 30/09/2025, sem definição de data de corte para os serviços em andamento.',
      ].join('\n'))],
    }),
  });
}

// CT-015 — invalid date in the source (31/02): never guessed, goes to review; other checks still run.
{
  const h: Header = { code: 'CT-015', category: 'WORKS', regional: 'SUDESTE', vendor: 'Construtora Horizonte Ltda.', object: 'Concretagem de estruturas.', start: '01/01/2025', end: '31/12/2025', ceiling: 300000 };
  SEED.push({
    title: 'Data inválida na origem',
    edgeCases: ['invalid-date'], traps: ['text-dates'],
    expected: { findings: [], reviews: ['INVALID_DATE'] },
    bundle: bundle(h, {
      lpu: WORKS_LPU(1500, '01/01/2025'),
      measurements: [
        meas(1501, 'CONCR-M3', '31/02/2025', '03/03/2025', 50, null),
        meas(1502, 'CONCR-M3', '15/04/2025', '17/04/2025', 60, null),
      ],
      invoices: [
        inv(1501, '4500150101', 1501, 'FATURA', '10/03/2025', 50, 540),
        inv(1502, '4500150102', 1502, 'FATURA', '30/04/2025', 60, 540),
      ],
    }),
  });
}

// CT-016 — unit price charged above the LPU in force on the execution date.
{
  const h: Header = { code: 'CT-016', category: 'CLEANING', regional: 'SUL', vendor: 'Asseio Brasil Facilities S.A.', object: 'Limpeza e conservação de áreas administrativas.', start: '01/01/2025', end: '31/12/2025', ceiling: 200000 };
  SEED.push({
    title: 'Preço acima da LPU',
    edgeCases: ['price-above-lpu'], traps: ['text-dates'],
    expected: { findings: ['PRICE_ABOVE_LPU'], reviews: [] },
    bundle: bundle(h, {
      lpu: CLEANING_LPU(1600, '01/01/2025'),
      measurements: [meas(1601, 'LIMP-M2', '10/03/2025', '12/03/2025', 4000, 99)],
      invoices: [inv(1601, '4500160101', 1601, 'FATURA', '31/03/2025', 4000, 4.8)],
    }),
  });
}

// CT-017 — billed quantity above the measured one, split across two entries of the same document.
{
  const h: Header = { code: 'CT-017', category: 'WORKS', regional: 'SUL', vendor: 'Terraplena Obras Civis Ltda.', object: 'Concretagem de estruturas.', start: '01/01/2025', end: '31/12/2025', ceiling: 300000 };
  SEED.push({
    title: 'Quantidade faturada maior que a medida',
    edgeCases: ['billed-qty-exceeds-measured'], traps: ['multiple-entries-per-doc', 'text-dates'],
    expected: { findings: ['BILLED_QTY_EXCEEDS_MEASURED'], reviews: [] },
    bundle: bundle(h, {
      lpu: WORKS_LPU(1700, '01/01/2025'),
      measurements: [meas(1701, 'CONCR-M3', '10/03/2025', '12/03/2025', 60, null)],
      invoices: [
        inv(1701, '4500170101', 1701, 'FATURA', '31/03/2025', 40, 540),
        inv(1702, '4500170101', 1701, 'FATURA', '31/03/2025', 35, 540),
      ],
    }),
  });
}

// CT-018 — AI demo. Two GED documents use long-form dates the parser does not read; the AI proposes the events,
// a manager approves them, and only then does the audit change (balance exceeded + execution during suspension).
{
  const h: Header = { code: 'CT-018', category: 'TELECOM', regional: 'SUL', vendor: 'Conecta Sudeste Engenharia de Redes S.A.', object: 'Instalação de fibra óptica e manutenção de enlaces.', start: '01/01/2025', end: '31/12/2025', ceiling: 100000, add1: 50000 };
  SEED.push({
    title: 'Aditivo e suspensão em redação que o parser não entende (IA com aprovação)',
    edgeCases: ['ai-resolved-addendum', 'ai-resolved-suspension'], traps: ['fixed-addendum-columns', 'suspension-only-in-free-text', 'text-dates'],
    expected: { findings: [], reviews: ['ADDENDUM_WITHOUT_EFFECT_DATE', 'UNRECOGNIZED_DATE_TEXT', 'UNRECOGNIZED_DATE_TEXT'] },
    expectedAfterApproval: { findings: ['BALANCE_EXCEEDED', 'EXECUTION_DURING_SUSPENSION'], reviews: [] },
    bundle: bundle(h, {
      lpu: TELECOM_LPU(1800),
      measurements: [
        meas(1801, 'FIB-INSTAL', '10/02/2025', '12/02/2025', 70, 99.5),
        meas(1802, 'MANUT-LINK', '15/02/2025', '17/02/2025', 50, 99.5), // inside the suspension the AI will propose
      ],
      invoices: [
        inv(1801, '4500180101', 1801, 'FATURA', '20/02/2025', 70, 1500),
        inv(1802, '4500180102', 1802, 'FATURA', '25/02/2025', 50, 320),
      ],
      documents: [
        ged(1802, 'ADITIVO', 'CT-018_termo_aditivo_1.txt', '10/01/2025', [
          'TERMO ADITIVO Nº 1 AO CONTRATO CT-018',
          'As partes resolvem acrescer ao valor global do contrato a importância de R$ 50.000,00 (cinquenta mil reais).',
          'O presente Termo Aditivo produzirá efeitos financeiros a partir de 1º de março de 2025.',
        ].join('\n')),
        ged(1803, 'COMUNICADO', 'CT-018_comunicado_suspensao.txt', '11/02/2025', [
          'COMUNICADO DA CONTRATANTE',
          'Em razão de readequação do cronograma, fica suspensa a execução dos serviços entre 12 de fevereiro de 2025 e 20 de fevereiro de 2025.',
        ].join('\n')),
      ],
    }),
  });
}

export const seedBundles = (): ContractBundle[] => SEED.map((s) => s.bundle);
