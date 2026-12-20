import { checkOpeningBalance, LedgerEntry, OpeningCheck } from '../balance/ledger';
import { IsoDate } from '../dates/br-date';
import { datesWritten } from '../legal-text/long-form-dates';
import { parseLegalText } from '../legal-text/parse-legal-text';
import { normalizeContractRow, RawContractRow } from '../normalize/contract';
import {
  normalizeInvoices, normalizeLpuRows, normalizeMeasurements,
  RawInvoiceRow, RawLpuRow, RawMeasurementRow,
} from '../normalize/rows';
import { buildPriceBook, PriceBook } from '../pricing/price-versions';
import { buildRuleContext } from '../rules/context';
import { RuleEngine } from '../rules/engine';
import { Invoice, Measurement } from '../normalize/rows';
import { Finding, InvoiceLink } from '../rules/types';
import { ApprovedEvent, buildTimeline, SourcedParsedEvent } from '../timeline/timeline';
import { ContractInput, ReviewItem, TimelineEvent } from '../types';

export interface GedDocument {
  id: number;
  type: string;
  fileName: string;
  /** Raw DD/MM/YYYY upload date from the source. */
  uploadedAt: string | null;
  text: string | null;
}

/** Everything the source holds about one contract, as read (dates still text, money still decimal). */
export interface ContractBundle {
  contract: RawContractRow;
  lpu: RawLpuRow[];
  measurements: RawMeasurementRow[];
  invoices: RawInvoiceRow[];
  documents: GedDocument[];
  /** AI-proposed events already approved by a manager. */
  approvedEvents: ApprovedEvent[];
}

export interface ParseReport {
  sourceRef: string;
  eventCount: number;
  reviews: ReviewItem[];
}

export interface AuditResult {
  contract: ContractInput;
  events: TimelineEvent[];
  priceBook: PriceBook;
  ledger: LedgerEntry[];
  findings: Finding[];
  reviews: ReviewItem[];
  opening: OpeningCheck | null;
  /** Per text source, what the deterministic parser understood and what it could not. */
  parseReports: ParseReport[];
  /** Normalized source rows and how each invoice entry was linked to a bulletin. */
  measurements: Measurement[];
  invoices: Invoice[];
  links: Map<number, InvoiceLink>;
}

const squash = (t: string) => t.normalize('NFC').replace(/\s+/g, ' ').trim().replace(/[.;]$/, '');

/** The approved quote and the flagged clause overlap: one contains the other, or every date written in the clause is in the quote. */
function coversClause(quote: string, excerpt: string): boolean {
  const q = squash(quote);
  const c = squash(excerpt);
  if (q.length > 0 && c.length > 0 && (q.includes(c) || c.includes(q))) return true;
  const inClause = datesWritten(c);
  const inQuote = new Set(datesWritten(q));
  return inClause.length > 0 && inClause.every((d) => inQuote.has(d));
}

/**
 * Pure end-to-end audit of one contract: normalize, parse legal text, build the timeline, resolve
 * prices, run the category rules. No I/O, no clock: "today" is injected. No AI participates.
 */
export function auditContract(bundle: ContractBundle, engine: RuleEngine, today: IsoDate): AuditResult {
  const reviews: ReviewItem[] = [];
  const { input: contract, reviews: contractReviews } = normalizeContractRow(bundle.contract);
  reviews.push(...contractReviews);

  // Deterministic text parsing over the notes and every GED document.
  const sources: { ref: string; text: string | null }[] = [
    { ref: 'ds_obs_juridica', text: contract.legalNotes },
    ...bundle.documents.map((d) => ({ ref: `ged:${d.id}`, text: d.text })),
  ];
  let parsed: SourcedParsedEvent[] = [];
  const parseReports: ParseReport[] = [];
  for (const s of sources) {
    const r = parseLegalText(s.text);
    parsed.push(...r.events.map((e) => ({ ...e, sourceRef: s.ref })));
    const rev = r.reviews.map<ReviewItem>((x) => ({ code: x.code, source: s.ref, excerpt: x.excerpt, rawDates: x.rawDates }));
    reviews.push(...rev);
    parseReports.push({ sourceRef: s.ref, eventCount: r.events.length, reviews: rev });
  }
  // Different sources stating different cutoffs: do not choose one.
  const cutoffs = [...new Set(parsed.filter((e) => e.type === 'TERMINATION').map((e) => e.startDate))];
  if (cutoffs.length > 1) {
    reviews.push({ code: 'CONFLICTING_CUTOFF', source: 'multiplas fontes', excerpt: cutoffs.join(' / '), rawDates: cutoffs });
    parsed = parsed.filter((e) => e.type !== 'TERMINATION');
  }

  const timeline = buildTimeline(contract, parsed, bundle.approvedEvents);
  reviews.push(...timeline.reviews);

  const lpu = normalizeLpuRows(bundle.lpu, today);
  const priceBook = buildPriceBook(contract.code, lpu.rows);
  const meas = normalizeMeasurements(bundle.measurements, today);
  const inv = normalizeInvoices(bundle.invoices, today);
  reviews.push(...lpu.reviews, ...priceBook.reviews, ...meas.reviews, ...inv.reviews);

  let ledger: LedgerEntry[] = [];
  let links = new Map<number, InvoiceLink>();
  const findings = engine.run(contract.category, (params) => {
    const built = buildRuleContext({
      contract, events: timeline.events, priceBook, measurements: meas.rows, invoices: inv.rows, params, today,
    });
    reviews.push(...built.reviews);
    ledger = built.ctx.ledger;
    links = built.ctx.links;
    return built.ctx;
  });

  let opening: OpeningCheck | null = null;
  if (contract.startDate) {
    const addenda = (contract.addendum1Cents ?? 0) + (contract.addendum2Cents ?? 0);
    opening = checkOpeningBalance(contract.declaredInitialBalanceCents, [contract.ceilingCents, contract.ceilingCents + addenda]);
    if (opening.diverges) {
      reviews.push({
        code: 'OPENING_BALANCE_MISMATCH', source: 'tb_contratos_mestre.vl_saldo_calculado',
        excerpt: `declared ${opening.declaredCents} not in [${opening.acceptableCents.join(', ')}]`,
      });
    }
  }

  // A long-form date the parser could not read is resolved only by an approved event that came from THAT clause of
  // THAT document: same source, and the approved quote covers the clause (or the dates written in it). Other
  // unreadable clauses in the same document stay in the review queue.
  const openReviews = reviews.filter((x) => !(x.code === 'UNRECOGNIZED_DATE_TEXT' && bundle.approvedEvents.some((e) => e.sourceRef === x.source && coversClause(e.quote, x.excerpt))));

  return {
    contract, events: timeline.events, priceBook, ledger, findings, reviews: openReviews, opening, parseReports,
    measurements: meas.rows, invoices: inv.rows, links,
  };
}
