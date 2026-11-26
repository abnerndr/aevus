import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { apiError, apiSuccess } from "@/lib/api-response";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };

export async function GET() {
  try {
    await getDb().execute(sql`select 1`);
    return apiSuccess({ status: "ok" }, { headers });
  } catch {
    return apiError(
      { code: "INDISPONIVEL", message: "Serviço temporariamente indisponível." },
      { status: 503, headers },
    );
  }
}
