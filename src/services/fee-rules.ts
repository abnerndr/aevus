import "server-only";

import { and, asc, eq, isNull, or } from "drizzle-orm";
import { DatabaseError } from "pg";

import { getDb } from "@/db/client";
import { feeRules } from "@/db/schema";
import type { FeeRule, FeeRuleInput } from "@/schemas/fee-rules";

const ruleFields = {
  id: feeRules.id,
  channel: feeRules.channel,
  listingType: feeRules.listingType,
  categoryId: feeRules.categoryId,
  commissionBps: feeRules.commissionBps,
  fixedFeeCents: feeRules.fixedFeeCents,
  shippingEstimateCents: feeRules.shippingEstimateCents,
  exampleLabel: feeRules.exampleLabel,
};

function toFeeRule(row: FeeRuleInput & { id: string; exampleLabel: string | null }): FeeRule {
  const { exampleLabel, ...fields } = row;
  return exampleLabel === null
    ? { ...fields, source: "custom", exampleLabel: null }
    : { ...fields, source: "example", exampleLabel };
}

function visibleTo(ownerId: string) {
  return or(eq(feeRules.ownerId, ownerId), isNull(feeRules.ownerId));
}

function ownedRule(ownerId: string, id: string) {
  return and(eq(feeRules.id, id), eq(feeRules.ownerId, ownerId));
}

export async function listFeeRules(ownerId: string, channel?: FeeRule["channel"]): Promise<FeeRule[]> {
  const rows = await getDb().select(ruleFields).from(feeRules)
    .where(and(visibleTo(ownerId), channel === undefined ? undefined : eq(feeRules.channel, channel)))
    .orderBy(asc(feeRules.channel), asc(feeRules.listingType), asc(feeRules.categoryId), asc(feeRules.id));
  return rows.map(toFeeRule);
}

export async function getFeeRule(ownerId: string, id: string): Promise<FeeRule | null> {
  const [row] = await getDb().select(ruleFields).from(feeRules)
    .where(and(eq(feeRules.id, id), visibleTo(ownerId)));
  return row ? toFeeRule(row) : null;
}

export async function createFeeRule(ownerId: string, input: FeeRuleInput): Promise<FeeRule | null> {
  const [row] = await getDb().insert(feeRules)
    .values({ ...input, ownerId, exampleLabel: null })
    .onConflictDoNothing({ target: [feeRules.ownerId, feeRules.channel, feeRules.listingType, feeRules.categoryId] })
    .returning(ruleFields);
  return row ? toFeeRule(row) : null;
}

type FeeRuleUpdate =
  | { status: "updated"; rule: FeeRule }
  | { status: "not_found" }
  | { status: "conflict" };

export async function updateFeeRule(ownerId: string, id: string, input: FeeRuleInput): Promise<FeeRuleUpdate> {
  const { channel, listingType, categoryId, commissionBps, fixedFeeCents, shippingEstimateCents } = input;
  try {
    const [row] = await getDb().update(feeRules)
      .set({ channel, listingType, categoryId, commissionBps, fixedFeeCents, shippingEstimateCents, updatedAt: new Date() })
      .where(ownedRule(ownerId, id))
      .returning(ruleFields);
    return row ? { status: "updated", rule: toFeeRule(row) } : { status: "not_found" };
  } catch (error) {
    const cause = error instanceof Error ? error.cause : undefined;
    if (cause instanceof DatabaseError && cause.code === "23505" &&
      cause.constraint === "fee_rules_owner_channel_type_category_key") {
      return { status: "conflict" };
    }
    throw error;
  }
}

export async function deleteFeeRule(ownerId: string, id: string): Promise<{ id: string } | null> {
  const [row] = await getDb().delete(feeRules).where(ownedRule(ownerId, id)).returning({ id: feeRules.id });
  return row ?? null;
}
