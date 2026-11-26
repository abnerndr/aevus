import type { NextRequest } from "next/server";

import { apiSuccess } from "@/lib/api-response";
import { invalidPayloadResponse, parseJsonBody, withSession } from "@/lib/auth/route";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import { feeRuleInputSchema, marketplaceChannelSchema } from "@/schemas/fee-rules";
import { createFeeRule, listFeeRules } from "@/services/fee-rules";

import { duplicateFeeRuleResponse } from "./responses";

export function GET(request: NextRequest) {
  return withSession(request, async (user, sessionId) => {
    const channel = marketplaceChannelSchema.optional().safeParse(request.nextUrl.searchParams.get("channel") ?? undefined);
    if (!channel.success) return invalidPayloadResponse();

    return apiSuccess(await listFeeRules(user.id, channel.data), {
      headers: { [sessionIdentityHeader]: sessionId },
    });
  });
}

export function POST(request: NextRequest) {
  return withSession(request, async (user) => {
    const input = await parseJsonBody(request, feeRuleInputSchema);
    if (!input.success) return invalidPayloadResponse();

    const rule = await createFeeRule(user.id, input.data);
    return rule ? apiSuccess(rule, { status: 201 }) : duplicateFeeRuleResponse();
  }, { requireSessionIdentity: true });
}
