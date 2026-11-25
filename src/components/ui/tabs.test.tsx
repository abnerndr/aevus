import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import { Tabs, TabsList, TabsTrigger } from "./tabs";

it("exposes vertical orientation on the tablist", () => {
  const html = renderToStaticMarkup(
    <Tabs defaultValue="resumo" orientation="vertical">
      <TabsList aria-label="Detalhes do pedido">
        <TabsTrigger value="resumo">Resumo</TabsTrigger>
        <TabsTrigger value="itens">Itens</TabsTrigger>
      </TabsList>
    </Tabs>,
  );
  const tablist = html.match(/<[^>]+\brole="tablist"[^>]*>/)?.[0];

  expect(tablist).toContain('aria-orientation="vertical"');
});
