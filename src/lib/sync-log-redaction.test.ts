import { describe, expect, it } from "vitest";

import { sanitizeSyncLogError, sanitizeSyncLogSummary } from "./sync-log-redaction";

describe("sync log redaction", () => {
  it("keeps allowlisted summary fields and drops secrets", () => {
    const summary = sanitizeSyncLogSummary({
      actionId: "pub-1",
      externalOrderId: "ORD-9",
      accessToken: "secret-token",
      authorization: "Bearer abc",
      cpf: "123.456.789-09",
      rawPayload: { huge: true },
      quantity: 3,
    });

    expect(summary).toEqual({
      actionId: "pub-1",
      externalOrderId: "ORD-9",
      quantity: 3,
    });
  });

  it("redacts tokens, callback codes, documents and XML in error text", () => {
    const detail = sanitizeSyncLogError(
      [
        "Falha Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig",
        "callback code=abc123XYZ",
        "CPF 529.982.247-25 e CNPJ 12.ABC.345/01DE-35",
        'XML <?xml version="1.0"?><nfeProc><NFe/></nfeProc>',
      ].join(" | "),
    );

    expect(detail).not.toMatch(/eyJhbGciOiJIUzI1NiJ9/);
    expect(detail).not.toMatch(/abc123XYZ/);
    expect(detail).not.toMatch(/529\.982\.247-25/);
    expect(detail).not.toMatch(/12\.ABC\.345\/01DE-35/);
    expect(detail).not.toMatch(/<nfeProc/);
    expect(detail).toMatch(/REDACTED/);
  });
});
