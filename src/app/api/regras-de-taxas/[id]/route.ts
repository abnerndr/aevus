import type { NextRequest } from "next/server";

import { apiSuccess } from "@/lib/api-response";
import { invalidPayloadResponse, parseJsonBody, withSession } from "@/lib/auth/route";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import { feeRuleIdSchema, feeRuleInputSchema } from "@/schemas/fee-rules";
import { deleteFeeRule, getFeeRule, updateFeeRule } from "@/services/fee-rules";

import { duplicateFeeRuleResponse, feeRuleNotFoundResponse } from "../responses";

type RuleRouteContext = { params: Promise<{ id: string }> };

export function GET(request: NextRequest, { params }: RuleRouteContext) {
  return withSession(request, async (user, sessionId) => {
    const id = feeRuleIdSchema.safeParse((await params).id);
    if (!id.success) return invalidPayloadResponse();

    const rule = await getFeeRule(user.id, id.data);
    return rule ? apiSuccess(rule, { headers: { [sessionIdentityHeader]: sessionId } }) : feeRuleNotFoundResponse();
  });
}

export function PUT(request: NextRequest, { params }: RuleRouteContext) {
  return withSession(request, async (user) => {
    const id = feeRuleIdSchema.safeParse((await params).id);
    if (!id.success) return invalidPayloadResponse();

    const input = await parseJsonBody(request, feeRuleInputSchema);
    if (!input.success) return invalidPayloadResponse();

    const update = await updateFeeRule(user.id, id.data, input.data);
    if (update.status === "conflict") return duplicateFeeRuleResponse();
    if (update.status === "not_found") return feeRuleNotFoundResponse();
    return apiSuccess(update.rule);
  }, { requireSessionIdentity: true });
}

export function DELETE(request: NextRequest, { params }: RuleRouteContext) {
  return withSession(request, async (user) => {
    const id = feeRuleIdSchema.safeParse((await params).id);
    if (!id.success) return invalidPayloadResponse();

    const removed = await deleteFeeRule(user.id, id.data);
    return removed ? apiSuccess(removed) : feeRuleNotFoundResponse();
  }, { requireSessionIdentity: true });
}
