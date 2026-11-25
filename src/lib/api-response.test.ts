import { describe, expect, it } from "vitest";
import { apiError, apiSuccess } from "./api-response";

describe("apiSuccess", () => {
  it("returns application data as a successful JSON response", async () => {
    const response = apiSuccess({ totalCentavos: 1290 });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({
      success: true,
      data: { totalCentavos: 1290 },
    });
  });

  it("preserves the caller's status and headers", () => {
    const response = apiSuccess(
      { id: "p1" },
      { status: 201, headers: { Location: "/api/produtos/p1" } },
    );

    expect(response.status).toBe(201);
    expect(response.headers.get("location")).toBe("/api/produtos/p1");
  });
});

describe("apiError", () => {
  it("returns the caller's error status with its public JSON payload", async () => {
    const response = apiError(
      { code: "NAO_ENCONTRADO", message: "Produto não encontrado." },
      { status: 404 },
    );

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({
      success: false,
      error: { code: "NAO_ENCONTRADO", message: "Produto não encontrado." },
    });
  });

  it("preserves field errors for validation responses", async () => {
    const response = apiError(
      {
        code: "VALIDACAO",
        message: "Confira os campos informados.",
        details: { nome: ["Informe o nome do produto."] },
      },
      { status: 422 },
    );

    expect(await response.json()).toEqual({
      success: false,
      error: {
        code: "VALIDACAO",
        message: "Confira os campos informados.",
        details: { nome: ["Informe o nome do produto."] },
      },
    });
  });
});
