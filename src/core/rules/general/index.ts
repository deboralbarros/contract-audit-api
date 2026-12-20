import { Rule } from '../types';
import { addendaAboveLimit, slaBelowTarget } from './contract-rules';
import { balanceOverrun, reversalAboveInvoice } from './balance-rules';
import { priceAboveLpu, totalMismatch } from './pricing-rules';
import { invoiceLinkage, quantityAboveMeasured } from './quantity-rules';
import { executionValidity } from './validity-rules';

/** Rules applied to every category. Packs may override, disable or extend them. */
export const GENERAL_RULES: Rule[] = [
  priceAboveLpu, totalMismatch, quantityAboveMeasured, invoiceLinkage,
  executionValidity, balanceOverrun, reversalAboveInvoice, addendaAboveLimit, slaBelowTarget,
];
