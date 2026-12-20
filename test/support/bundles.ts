import { ContractBundle } from '../../src/core/audit/audit-contract';
import { cleanBundle } from '../fixtures/builders';

/** A clean bundle for a distinct contract code, with source ids shifted so several can coexist. */
export function bundleFor(code: string, offset: number, over: Parameters<typeof cleanBundle>[0] = {}): ContractBundle {
  const b = cleanBundle(over);
  return {
    ...b,
    contract: { ...b.contract, cd_contrato: code },
    lpu: b.lpu.map((l) => ({ ...l, id_seq: l.id_seq + offset })),
    measurements: b.measurements.map((m) => ({ ...m, id_boletim: m.id_boletim + offset })),
    invoices: b.invoices.map((i) => ({
      ...i, id_lancamento: i.id_lancamento + offset, id_boletim_ref: i.id_boletim_ref === null ? null : i.id_boletim_ref + offset,
    })),
    documents: b.documents.map((d) => ({ ...d, id: d.id + offset })),
  };
}
