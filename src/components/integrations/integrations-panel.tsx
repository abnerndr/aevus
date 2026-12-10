"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookOpen,
  Download,
  ExternalLink,
  Loader2,
  PlugZap,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { apiRequestErrorMessage, requestApi } from "@/lib/api-request";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import type { ChannelIntegration, SyncLogPublic } from "@/schemas/stores";

import { integrationQueryKeys } from "./integration-query";

type IntegrationsPayload = {
  channels: ChannelIntegration[];
  logs?: SyncLogPublic[];
};

function statusVariant(status: ChannelIntegration["status"]) {
  switch (status) {
    case "connected":
      return "default" as const;
    case "pending":
      return "secondary" as const;
    case "error":
      return "destructive" as const;
    default:
      return "outline" as const;
  }
}

function WelcomeOnboarding({
  connectedCount,
  totalChannels,
}: {
  connectedCount: number;
  totalChannels: number;
}) {
  const allConnected = connectedCount === totalChannels && totalChannels > 0;

  return (
    <Alert>
      <Sparkles />
      <AlertTitle>
        {allConnected
          ? "Suas lojas estão vinculadas"
          : "Bem-vindo às Integrações"}
      </AlertTitle>
      <AlertDescription>
        <div className="space-y-3">
          <p>
            {allConnected
              ? "Você já autorizou todos os canais disponíveis. Tokens ficam criptografados por loja nesta conta — sem variáveis de ambiente por tenant."
              : "Conecte Mercado Livre, Shopee e TikTok Shop pela plataforma. Cada vendedor autoriza a própria loja; o aplicativo OAuth é único do Aevus e as credenciais da loja ficam criptografadas no banco."}
          </p>
          <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
            <li>Abra o guia do canal e confira os links oficiais.</li>
            <li>Clique em Conectar Loja e autorize no site do marketplace.</li>
            <li>Use Testar Conexão e publique o primeiro produto no catálogo.</li>
          </ol>
          <p className="text-xs text-muted-foreground">
            Progresso: {connectedCount} de {totalChannels} canais conectados.
          </p>
        </div>
      </AlertDescription>
    </Alert>
  );
}

function ChannelGuideDialog({ channel }: { channel: ChannelIntegration }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          <BookOpen data-icon="inline-start" />
          Guia passo a passo
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Como conectar {channel.title}</DialogTitle>
          <DialogDescription>{channel.guide.summary}</DialogDescription>
        </DialogHeader>
        <div className="space-y-5 text-sm">
          <section className="space-y-2">
            <h3 className="font-medium">Pré-requisitos</h3>
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              {channel.guide.prerequisites.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
          <section className="space-y-2">
            <h3 className="font-medium">Permissões solicitadas</h3>
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              {channel.guide.permissions.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
          <section className="space-y-3">
            <h3 className="font-medium">Passos no painel</h3>
            <ol className="space-y-3">
              {channel.guide.steps.map((step, index) => (
                <li key={step.title} className="space-y-1">
                  <p className="font-medium">
                    {index + 1}. {step.title}
                  </p>
                  <p className="text-muted-foreground">{step.detail}</p>
                </li>
              ))}
            </ol>
          </section>
          <section className="space-y-2">
            <h3 className="font-medium">Links oficiais</h3>
            <ul className="space-y-2">
              {channel.guide.officialLinks.map((link) => (
                <li key={link.url}>
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center gap-1.5 text-foreground underline-offset-4 hover:underline"
                  >
                    {link.label}
                    <ExternalLink className="size-3.5 shrink-0 opacity-70" />
                  </a>
                </li>
              ))}
            </ul>
          </section>
          <p className="text-xs text-muted-foreground">
            Referência técnica da plataforma: {channel.guide.docsPath}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ChannelCard({
  channel,
  sessionId,
}: {
  channel: ChannelIntegration;
  sessionId: string;
}) {
  const queryClient = useQueryClient();
  const [pendingAction, setPendingAction] = useState<"connect" | "test" | "import" | null>(null);

  const connectMutation = useMutation({
    mutationFn: async () => {
      setPendingAction("connect");
      return requestApi<{ started: true; authorizationUrl?: string }>(
        `/api/integracoes/${channel.channel}/conectar`,
        {
          method: "POST",
          headers: { [sessionIdentityHeader]: sessionId },
          body: "{}",
        },
      );
    },
    onSuccess: (data) => {
      if (data.authorizationUrl) {
        const label =
          channel.channel === "shopee"
            ? "Shopee"
            : channel.channel === "mercado_livre"
              ? "Mercado Livre"
              : channel.channel === "tiktok_shop"
                ? "TikTok Shop"
                : channel.title;
        toast.success(`Redirecionando para autorizar na ${label}…`);
        window.location.assign(data.authorizationUrl);
        return;
      }
      toast.success("Conexão iniciada.");
      void queryClient.invalidateQueries({ queryKey: integrationQueryKeys.all(sessionId) });
    },
    onError: (error) => {
      toast.error(apiRequestErrorMessage(error));
      void queryClient.invalidateQueries({ queryKey: integrationQueryKeys.all(sessionId) });
    },
    onSettled: () => setPendingAction(null),
  });

  const testMutation = useMutation({
    mutationFn: async () => {
      setPendingAction("test");
      return requestApi<{ ok: true }>(`/api/integracoes/${channel.channel}/testar`, {
        method: "POST",
        headers: { [sessionIdentityHeader]: sessionId },
        body: "{}",
      });
    },
    onSuccess: () => {
      toast.success("Conexão validada.");
      void queryClient.invalidateQueries({ queryKey: integrationQueryKeys.all(sessionId) });
    },
    onError: (error) => {
      toast.error(apiRequestErrorMessage(error));
      void queryClient.invalidateQueries({ queryKey: integrationQueryKeys.all(sessionId) });
    },
    onSettled: () => setPendingAction(null),
  });

  const importOrdersMutation = useMutation({
    mutationFn: async () => {
      setPendingAction("import");
      if (!channel.store?.id) {
        throw new Error("Conecte a loja antes de importar pedidos.");
      }
      const path =
        channel.channel === "tiktok_shop"
          ? "/api/integracoes/tiktok_shop/importar-pedidos"
          : "/api/integracoes/shopee/importar-pedidos";
      return requestApi<{ imported: number; created: number }>(path, {
        method: "POST",
        headers: { [sessionIdentityHeader]: sessionId },
        body: JSON.stringify({ storeId: channel.store.id }),
      });
    },
    onSuccess: (data) => {
      toast.success(
        `Pedidos importados: ${data.imported} (${data.created} novos).`,
      );
      void queryClient.invalidateQueries({ queryKey: integrationQueryKeys.all(sessionId) });
    },
    onError: (error) => {
      toast.error(apiRequestErrorMessage(error));
    },
    onSettled: () => setPendingAction(null),
  });

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle>
              <h2 className="text-base font-medium leading-snug">{channel.title}</h2>
            </CardTitle>
            <CardDescription>{channel.guide.summary}</CardDescription>
          </div>
          <Badge variant={statusVariant(channel.status)}>{channel.statusLabel}</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {channel.store ? (
          <p className="text-sm text-muted-foreground">
            Loja: <span className="text-foreground">{channel.store.shopName}</span>
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            Nenhuma loja vinculada ainda. Use Conectar Loja para autorizar pelo OAuth da plataforma.
          </p>
        )}
        {channel.guide.officialLinks[0] ? (
          <p className="text-sm">
            <a
              href={channel.guide.officialLinks[0].url}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-1.5 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              {channel.guide.officialLinks[0].label}
              <ExternalLink className="size-3.5 shrink-0" />
            </a>
          </p>
        ) : null}
        {!channel.adapterAvailable ? (
          <Alert>
            <ShieldAlert />
            <AlertTitle>Integração em preparação</AlertTitle>
            <AlertDescription>
              O adapter deste canal ainda não está liberado. Use o guia para se preparar; Conectar
              Loja e Testar Conexão informam a indisponibilidade sem marcar sucesso falso.
            </AlertDescription>
          </Alert>
        ) : null}
        {channel.status === "pending" ? (
          <Alert>
            <Loader2 />
            <AlertTitle>Conexão pendente</AlertTitle>
            <AlertDescription>
              A autorização ainda não foi concluída. Finalize o fluxo do marketplace ou tente
              conectar novamente.
            </AlertDescription>
          </Alert>
        ) : null}
        {channel.status === "error" ? (
          <Alert variant="destructive">
            <ShieldAlert />
            <AlertTitle>Falha na conexão</AlertTitle>
            <AlertDescription>
              Revise o guia do canal e os logs recentes. Em seguida, tente conectar ou testar
              novamente.
            </AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
      <CardFooter className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          disabled={pendingAction !== null}
          onClick={() => connectMutation.mutate()}
        >
          {pendingAction === "connect" ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <PlugZap data-icon="inline-start" />}
          Conectar Loja
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={pendingAction !== null}
          onClick={() => testMutation.mutate()}
        >
          {pendingAction === "test" ? <Loader2 className="animate-spin" data-icon="inline-start" /> : null}
          Testar Conexão
        </Button>
        {(channel.channel === "shopee" || channel.channel === "tiktok_shop")
        && channel.status === "connected"
        && channel.store ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={pendingAction !== null}
            onClick={() => importOrdersMutation.mutate()}
          >
            {pendingAction === "import" ? (
              <Loader2 className="animate-spin" data-icon="inline-start" />
            ) : (
              <Download data-icon="inline-start" />
            )}
            Importar pedidos
          </Button>
        ) : null}
        <ChannelGuideDialog channel={channel} />
      </CardFooter>
    </Card>
  );
}

export function IntegrationsPanel({ sessionId }: { sessionId: string }) {
  const query = useQuery({
    queryKey: integrationQueryKeys.all(sessionId),
    queryFn: () =>
      requestApi<IntegrationsPayload>("/api/integracoes?logs=1", {
        headers: { [sessionIdentityHeader]: sessionId },
      }),
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const notify = (
      key: string,
      successMessage: string,
      errorMessage: string,
    ) => {
      const value = params.get(key);
      if (!value) return false;
      if (value === "connected") toast.success(successMessage);
      else if (value === "error") toast.error(errorMessage);
      params.delete(key);
      params.delete("reason");
      return true;
    };
    const changed =
      notify(
        "ml",
        "Mercado Livre conectado com sucesso.",
        "Não foi possível concluir a autorização do Mercado Livre. Veja os logs.",
      )
      || notify(
        "shopee",
        "Shopee conectada com sucesso.",
        "Não foi possível concluir a autorização da Shopee. Veja os logs.",
      )
      || notify(
        "tiktok",
        "TikTok Shop conectado com sucesso.",
        "Não foi possível concluir a autorização do TikTok Shop. Veja os logs.",
      );
    if (!changed) return;
    const next = `${window.location.pathname}${params.toString() ? `?${params}` : ""}`;
    window.history.replaceState({}, "", next);
  }, []);

  if (query.isPending) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        Carregando suas lojas…
      </div>
    );
  }

  if (query.isError) {
    return (
      <Alert variant="destructive">
        <ShieldAlert />
        <AlertTitle>Não foi possível carregar as integrações</AlertTitle>
        <AlertDescription>{apiRequestErrorMessage(query.error)}</AlertDescription>
      </Alert>
    );
  }

  const logs = query.data.logs ?? [];
  const connectedCount = query.data.channels.filter((c) => c.status === "connected").length;

  return (
    <div className="space-y-8">
      <WelcomeOnboarding
        connectedCount={connectedCount}
        totalChannels={query.data.channels.length}
      />

      <div className="grid gap-4 lg:grid-cols-3">
        {query.data.channels.map((channel) => (
          <ChannelCard key={channel.channel} channel={channel} sessionId={sessionId} />
        ))}
      </div>

      <section className="space-y-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold tracking-tight">Logs recentes</h2>
          <p className="text-sm text-muted-foreground">
            Resumos seguros das tentativas de conexão e sincronização desta conta.
          </p>
        </div>
        {logs.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum log registrado ainda.</p>
        ) : (
          <ul className="space-y-2">
            {logs.map((log) => (
              <li
                key={log.id}
                className="rounded-lg border border-border/70 px-3 py-2 text-sm"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={log.status === "error" ? "destructive" : "secondary"}>
                    {log.status}
                  </Badge>
                  <span className="font-medium">{log.action}</span>
                  {log.channel ? (
                    <span className="text-muted-foreground">{log.channel}</span>
                  ) : null}
                  <span className="text-xs text-muted-foreground">
                    {new Date(log.createdAt).toLocaleString("pt-BR")}
                  </span>
                </div>
                {log.errorDetail ? (
                  <p className="mt-1 text-muted-foreground">{log.errorDetail}</p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
