import "server-only";

import { getDb } from "@/db/client";
import { isUniqueViolation } from "@/db/postgres-error";
import type { FeeRule, FeeRuleInput } from "@/schemas/fee-rules";

const ruleSelection = {
  id: true,
  channel: true,
  listingType: true,
  categoryId: true,
  commissionBps: true,
  fixedFeeCents: true,
  shippingEstimateCents: true,
  exampleLabel: true,
} as const;

type FeeRuleRow = FeeRuleInput & { id: string; exampleLabel: string | null };

function toFeeRule(row: FeeRuleRow): FeeRule {
  const { exampleLabel, ...fields } = row;
  return exampleLabel === null
    ? { ...fields, source: "custom", exampleLabel: null }
    : { ...fields, source: "example", exampleLabel };
}

export async function listFeeRules(ownerId: string, channel?: FeeRule["channel"]): Promise<FeeRule[]> {
  const rows = await getDb().feeRule.findMany({
    where: {
      OR: [{ ownerId }, { ownerId: null }],
      ...(channel ? { channel } : {}),
    },
    select: ruleSelection,
    orderBy: [{ channel: "asc" }, { listingType: "asc" }, { categoryId: "asc" }, { id: "asc" }],
  });
  return rows.map(toFeeRule);
}

export async function getFeeRule(ownerId: string, id: string): Promise<FeeRule | null> {
  const row = await getDb().feeRule.findFirst({
    where: { id, OR: [{ ownerId }, { ownerId: null }] },
    select: ruleSelection,
  });
  return row ? toFeeRule(row) : null;
}

export async function createFeeRule(ownerId: string, input: FeeRuleInput): Promise<FeeRule | null> {
  try {
    const row = await getDb().feeRule.create({
      data: { ...input, ownerId, exampleLabel: null },
      select: ruleSelection,
    });
    return toFeeRule(row);
  } catch (error) {
    if (isUniqueViolation(error, "fee_rules_owner_channel_type_category_key")) return null;
    throw error;
  }
}

type FeeRuleUpdate =
  | { status: "updated"; rule: FeeRule }
  | { status: "not_found" }
  | { status: "conflict" };

export async function updateFeeRule(ownerId: string, id: string, input: FeeRuleInput): Promise<FeeRuleUpdate> {
  const { channel, listingType, categoryId, commissionBps, fixedFeeCents, shippingEstimateCents } = input;
  try {
    const result = await getDb().feeRule.updateMany({
      where: { id, ownerId },
      data: { channel, listingType, categoryId, commissionBps, fixedFeeCents, shippingEstimateCents },
    });
    if (result.count === 0) return { status: "not_found" };
    const row = await getDb().feeRule.findFirst({ where: { id, ownerId }, select: ruleSelection });
    return row ? { status: "updated", rule: toFeeRule(row) } : { status: "not_found" };
  } catch (error) {
    if (isUniqueViolation(error, "fee_rules_owner_channel_type_category_key")) return { status: "conflict" };
    throw error;
  }
}

export async function deleteFeeRule(ownerId: string, id: string): Promise<{ id: string } | null> {
  const result = await getDb().feeRule.deleteMany({ where: { id, ownerId } });
  return result.count === 1 ? { id } : null;
}
