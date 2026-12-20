import { createHash } from 'crypto';
import { AuditResult, ContractBundle } from '../../core/audit/audit-contract';
import { parseBrDate } from '../../core/dates/br-date';
import { naturalKey } from '../../core/rules/types';
import { TimelineEvent } from '../../core/types';
import { fromIso, toBig } from '../../infra/prisma/convert';
import { Prisma } from '../../infra/prisma/prisma.service';
import { sha256 } from './source-reader';

type Tx = Prisma.TransactionClient;

export const eventKey = (e: TimelineEvent): string =>
  [e.type, e.effectiveDate, e.endDate ?? '', e.addendumIndex ?? '', e.origin, e.sourceRef].join('|');

export const reviewKey = (r: { code: string; source: string; excerpt: string }): string =>
  `${r.code}|${r.source}|${createHash('sha1').update(r.excerpt).digest('hex').slice(0, 12)}`;

const json = (v: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(v ?? null)) as Prisma.InputJsonValue;

export interface PersistStats {
  events: number;
  findings: number;
  reviews: number;
}

/**
 * Writes the audit of one contract. Idempotent: every table is keyed by a natural or source key and
 * upserted. Human decisions (status, version, decision rows) are never touched. Rows that disappear
 * are deactivated or superseded, never deleted (the application role has no DELETE).
 */
export async function persistAudit(tx: Tx, bundle: ContractBundle, r: AuditResult, sourceHash: string, now: Date): Promise<PersistStats> {
  const c = r.contract;
  const base = {
    category: c.category, regional: c.regional,
    startDate: fromIso(c.startDate), originalEndDate: fromIso(c.originalEndDate), extensionEndDate: fromIso(c.extensionEndDate),
    ceilingCents: BigInt(c.ceilingCents), addendum1Cents: toBig(c.addendum1Cents), addendum2Cents: toBig(c.addendum2Cents),
    declaredInitialBalanceCents: toBig(c.declaredInitialBalanceCents), legalNotes: c.legalNotes,
    sourceHash, lastIngestedAt: now,
  };
  await tx.contract.upsert({ where: { code: c.code }, create: { code: c.code, ...base }, update: base });

  // Timeline: upsert current events, supersede the ones no longer produced.
  const keys: string[] = [];
  for (const e of r.events) {
    const key = eventKey(e);
    keys.push(key);
    const data = {
      type: e.type, effectiveDate: fromIso(e.effectiveDate) as Date, endDate: fromIso(e.endDate), amountCents: toBig(e.amountCents),
      addendumIndex: e.addendumIndex, origin: e.origin, sourceRef: e.sourceRef, quote: e.quote, needsReview: e.needsReview, supersededAt: null,
    };
    await tx.contractEvent.upsert({ where: { contractCode_eventKey: { contractCode: c.code, eventKey: key } }, create: { contractCode: c.code, eventKey: key, ...data }, update: data });
  }
  await tx.contractEvent.updateMany({ where: { contractCode: c.code, supersededAt: null, eventKey: { notIn: keys } }, data: { supersededAt: now } });

  for (const v of r.priceBook.versions) {
    const data = {
      contractCode: c.code, itemCode: v.itemCode, unitPriceCents: BigInt(v.unitPriceCents), validFrom: fromIso(v.validFrom),
      sourceValidTo: fromIso(v.validTo), resolvedTo: fromIso(v.resolvedTo), addendumOrigin: v.addendumOrigin,
    };
    await tx.priceVersion.upsert({ where: { sourceSeq: v.seq }, create: { sourceSeq: v.seq, ...data }, update: data });
  }

  const measurementIds = new Map<number, bigint>();
  for (const m of r.measurements) {
    const data = {
      contractCode: c.code, itemCode: m.itemCode, executionDate: fromIso(m.executionDate), approvalDate: fromIso(m.approvalDate),
      qty: m.qty, slaPct: m.slaPct,
    };
    const row = await tx.measurement.upsert({ where: { sourceId: m.id }, create: { sourceId: m.id, ...data }, update: data });
    measurementIds.set(m.id, row.id);
  }

  for (const i of r.invoices) {
    const link = r.links.get(i.id);
    const data = {
      contractCode: c.code, docNumber: i.docNumber, boletimRef: i.boletimRef, type: i.type, issueDate: fromIso(i.issueDate), qty: i.qty,
      unitPriceCents: BigInt(i.unitPriceCents), totalCents: BigInt(i.totalCents), signedCents: BigInt(i.type === 'REVERSAL' ? -i.totalCents : i.totalCents),
      linkedMeasurementId: link?.measurement ? measurementIds.get(link.measurement.id) ?? null : null, linkStatus: link?.status ?? 'ORPHAN',
    };
    await tx.invoiceEntry.upsert({ where: { sourceId: i.id }, create: { sourceId: i.id, ...data }, update: data });
  }

  for (const [seq, e] of r.ledger.entries()) {
    const data = {
      seq, date: fromIso(e.date) as Date, signedCents: BigInt(e.signedCents), cumulativeConsumedCents: BigInt(e.cumulativeConsumedCents),
      ceilingCents: BigInt(e.ceilingCents), balanceCents: BigInt(e.balanceCents), overrun: e.overrun,
    };
    await tx.ledgerEntry.upsert({
      where: { contractCode_invoiceSourceId: { contractCode: c.code, invoiceSourceId: e.movementId } },
      create: { contractCode: c.code, invoiceSourceId: e.movementId, ...data }, update: data,
    });
  }

  // Exceptions: refresh evidence, keep status/version/decision untouched; deactivate the ones not detected now.
  const found: string[] = [];
  for (const f of r.findings) {
    const key = naturalKey(f);
    found.push(key);
    const data = {
      code: f.code, severity: f.severity, ruleId: f.ruleId, subjectType: f.subjectType, subjectId: f.subjectId,
      impactCents: toBig(f.impactCents), evidence: json(f.evidence), active: true, lastDetectedAt: now,
    };
    await tx.auditException.upsert({
      where: { contractCode_naturalKey: { contractCode: c.code, naturalKey: key } },
      create: { contractCode: c.code, naturalKey: key, ...data }, update: data,
    });
  }
  await tx.auditException.updateMany({ where: { contractCode: c.code, active: true, naturalKey: { notIn: found } }, data: { active: false } });

  const reviewKeys: string[] = [];
  for (const rv of r.reviews) {
    const key = reviewKey(rv);
    if (reviewKeys.includes(key)) continue;
    reviewKeys.push(key);
    const data = { code: rv.code, source: rv.source, excerpt: rv.excerpt, rawDates: json(rv.rawDates ?? []), active: true };
    await tx.manualReviewItem.upsert({
      where: { contractCode_naturalKey: { contractCode: c.code, naturalKey: key } },
      create: { contractCode: c.code, naturalKey: key, ...data }, update: data,
    });
  }
  await tx.manualReviewItem.updateMany({ where: { contractCode: c.code, active: true, naturalKey: { notIn: reviewKeys } }, data: { active: false } });

  for (const d of bundle.documents) {
    const text = d.text ?? '';
    const report = r.parseReports.find((p) => p.sourceRef === `ged:${d.id}`);
    const data = {
      contractCode: c.code, type: d.type, fileName: d.fileName, uploadedAt: fromIso(parseBrDate(d.uploadedAt)),
      contentSha256: sha256(text), charCount: text.length,
      parseReport: json({ eventCount: report?.eventCount ?? 0, reviews: report?.reviews ?? [] }), ingestedAt: now,
    };
    await tx.document.upsert({ where: { sourceId: d.id }, create: { sourceId: d.id, ...data }, update: data });
  }
  return { events: r.events.length, findings: r.findings.length, reviews: reviewKeys.length };
}
