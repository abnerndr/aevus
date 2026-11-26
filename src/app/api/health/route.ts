import { getDb } from "@/db/client";
import { apiError, apiSuccess } from "@/lib/api-response";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };
const readinessQuery = { text: "select 1", query_timeout: 1_000 };

export async function GET() {
  try {
    await getDb().$client.query(readinessQuery);
    return apiSuccess({ status: "ok" }, { headers });
  } catch {
    return apiError(
      { code: "INDISPONIVEL", message: "Serviço temporariamente indisponível." },
      { status: 503, headers },
    );
  }
}
