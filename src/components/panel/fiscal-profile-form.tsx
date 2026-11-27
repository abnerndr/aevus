"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ApiRequestError, apiRequestErrorMessage, requestApi } from "@/lib/api-request";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import {
  csosnOptions,
  defaultsForRegime,
  fiscalProfileFormSchema,
  type FiscalProfileFormInput,
  type FiscalProfilePublic,
  type TaxRegime,
} from "@/schemas/fiscal-profile";

const endpoint = "/api/configuracoes/fiscal";

function fiscalQueryKey(sessionId: string) {
  return ["fiscal-profile", sessionId] as const;
}

function emptyForm(regime: TaxRegime = "MEI"): FiscalProfileFormInput {
  const defaults = defaultsForRegime(regime);
  return {
    taxRegime: regime,
    cnpj: "",
    razaoSocial: "",
    ie: "",
    defaultCfop: defaults.defaultCfop,
    defaultCsosn: defaults.defaultCsosn,
    street: "",
    number: "",
    neighborhood: "",
    city: "",
    state: "",
    postalCode: "",
    municipalityCode: "",
    complement: "",
    certificatePassword: "",
  };
}

function toFormValues(profile: FiscalProfilePublic): FiscalProfileFormInput {
  return {
    taxRegime: profile.taxRegime,
    cnpj: profile.cnpj,
    razaoSocial: profile.razaoSocial,
    ie: profile.ie ?? "",
    defaultCfop: profile.defaultCfop,
    defaultCsosn: profile.defaultCsosn,
    street: profile.address.street,
    number: profile.address.number,
    neighborhood: profile.address.neighborhood,
    city: profile.address.city,
    state: profile.address.state,
    postalCode: profile.address.postalCode,
    municipalityCode: profile.address.municipalityCode,
    complement: profile.address.complement ?? "",
    certificatePassword: "",
  } satisfies FiscalProfileFormInput;
}

async function fileToBase64(file: File) {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function SessionChangedNotice({ error }: { error: ApiRequestError }) {
  return (
    <div className="space-y-3">
      <p className="text-destructive" role="alert">{error.message}</p>
      <Button onClick={() => window.location.reload()} variant="outline">Recarregar página</Button>
    </div>
  );
}

function FiscalGuide() {
  return (
    <details className="rounded-lg border border-border/80 bg-muted/30 p-4 text-sm">
      <summary className="cursor-pointer font-medium">Guia fiscal (MEI e Simples Nacional)</summary>
      <div className="mt-3 space-y-2 text-muted-foreground">
        <p>
          Escolha o regime da empresa. O CRT é preenchido automaticamente: <strong>4</strong> para MEI e{" "}
          <strong>1</strong> para Simples Nacional, conforme a NT 2024.001 da NF-e.
        </p>
        <p>
          CFOP e CSOSN padrão são configuração do vendedor ou do contador para emissão. Eles não substituem
          orientação tributária individual e podem ser ajustados por operação na emissão (tarefa posterior).
        </p>
        <p>
          A alíquota usada nos cálculos de margem fica em Preferências gerais. Não há um segundo campo de
          alíquota neste formulário.
        </p>
        <p>
          O certificado A1 (.pfx/.p12) é validado estruturalmente (senha, chave e certificado) e guardado
          criptografado. A cadeia de confiança da AC é conferida pelo provedor fiscal na emissão.
        </p>
        <p>
          O envio local do A1 <strong>não cadastra</strong> o emissor na Focus NFe. A conexão com a Focus e o
          provisionamento do emissor entram na tarefa de emissão (T13).
        </p>
        <p>
          Consulte também o guia em <code>docs/fiscal-mei-simples.md</code>.
        </p>
      </div>
    </details>
  );
}

type SavePayload = ReturnType<typeof fiscalProfileFormSchema.parse> & {
  certificate?: { pfxBase64: string; password: string };
};

function FiscalForm({
  profile,
  sessionId,
}: {
  profile: FiscalProfilePublic | null;
  sessionId: string;
}) {
  const queryClient = useQueryClient();
  const queryKey = fiscalQueryKey(sessionId);
  const [certificateFile, setCertificateFile] = useState<File | null>(null);
  const [certificateInputKey, setCertificateInputKey] = useState(0);
  const form = useForm<FiscalProfileFormInput, unknown, ReturnType<typeof fiscalProfileFormSchema.parse>>({
    resolver: zodResolver(fiscalProfileFormSchema),
    defaultValues: profile ? toFormValues(profile) : emptyForm(),
    mode: "onChange",
  });
  const taxRegime = useWatch({ control: form.control, name: "taxRegime" }) as TaxRegime;
  const crt = defaultsForRegime(taxRegime).crt;
  const previousRegime = useRef(taxRegime);

  useEffect(() => {
    if (previousRegime.current === taxRegime) return;
    previousRegime.current = taxRegime;
    const next = defaultsForRegime(taxRegime);
    form.setValue("defaultCfop", next.defaultCfop, { shouldValidate: true });
    form.setValue("defaultCsosn", next.defaultCsosn, { shouldValidate: true });
  }, [taxRegime, form]);

  const save = useMutation({
    mutationFn: (data: SavePayload) =>
      requestApi<FiscalProfilePublic>(endpoint, {
        method: "PUT",
        headers: { [sessionIdentityHeader]: sessionId },
        body: JSON.stringify({
          taxRegime: data.taxRegime,
          cnpj: data.cnpj,
          razaoSocial: data.razaoSocial,
          ie: data.ie,
          defaultCfop: data.defaultCfop,
          defaultCsosn: data.defaultCsosn,
          address: data.address,
          ...(data.certificate ? { certificate: data.certificate } : {}),
        }),
      }),
    onMutate: () => queryClient.cancelQueries({ queryKey }),
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKey, saved);
      form.reset(toFormValues(saved));
      setCertificateFile(null);
      setCertificateInputKey((value) => value + 1);
      toast.success("Perfil fiscal salvo.");
    },
    onError: (error) => {
      if (error instanceof ApiRequestError && error.status === 401) {
        queryClient.clear();
        window.location.replace("/login");
        return;
      }
      form.setError("root.server", { message: apiRequestErrorMessage(error) });
    },
  });

  if (save.error instanceof ApiRequestError && save.error.status === 409) {
    return <SessionChangedNotice error={save.error} />;
  }

  const serverError = form.formState.errors.root?.server?.message;

  return (
    <Form {...form}>
      <form
        className="space-y-6"
        noValidate
        onSubmit={form.handleSubmit(async (data) => {
          const certificatePassword = form.getValues("certificatePassword")?.trim() ?? "";
          if (certificateFile && !certificatePassword) {
            form.setError("certificatePassword", {
              message: "Informe a senha do certificado A1.",
            });
            return;
          }
          if (!certificateFile && certificatePassword) {
            form.setError("certificatePassword", {
              message: "Selecione o arquivo .pfx ou .p12 do certificado A1.",
            });
            return;
          }

          let certificate: SavePayload["certificate"];
          if (certificateFile) {
            certificate = {
              pfxBase64: await fileToBase64(certificateFile),
              password: certificatePassword,
            };
          }

          save.mutate({ ...data, certificate });
        })}
      >
        <fieldset className="grid gap-5" disabled={save.isPending}>
          <FormField
            control={form.control}
            name="taxRegime"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Regime tributário</FormLabel>
                <FormControl>
                  <ToggleGroup
                    type="single"
                    value={field.value}
                    onValueChange={(value) => {
                      if (value === "MEI" || value === "SIMPLES_NACIONAL") field.onChange(value);
                    }}
                    variant="outline"
                    className="justify-start"
                  >
                    <ToggleGroupItem value="MEI" aria-label="MEI">MEI</ToggleGroupItem>
                    <ToggleGroupItem value="SIMPLES_NACIONAL" aria-label="Simples Nacional">
                      Simples Nacional
                    </ToggleGroupItem>
                  </ToggleGroup>
                </FormControl>
                <FormDescription>
                  CRT automático: {crt} ({taxRegime === "MEI" ? "MEI" : "Simples Nacional"}).
                </FormDescription>
                <FormMessage role="alert" />
              </FormItem>
            )}
          />

          <div className="grid gap-5 sm:grid-cols-2">
            <FormField control={form.control} name="cnpj" render={({ field }) => (
              <FormItem>
                <FormLabel>CNPJ</FormLabel>
                <FormControl>
                  <Input {...field} autoComplete="off" className="h-10" placeholder="00.000.000/0000-00" />
                </FormControl>
                <FormDescription>Aceita CNPJ numérico ou alfanumérico (14 caracteres).</FormDescription>
                <FormMessage role="alert" />
              </FormItem>
            )} />
            <FormField control={form.control} name="razaoSocial" render={({ field }) => (
              <FormItem>
                <FormLabel>Razão social</FormLabel>
                <FormControl><Input {...field} className="h-10" /></FormControl>
                <FormMessage role="alert" />
              </FormItem>
            )} />
            <FormField control={form.control} name="ie" render={({ field }) => (
              <FormItem>
                <FormLabel>Inscrição Estadual</FormLabel>
                <FormControl><Input {...field} className="h-10" placeholder="ISENTO ou número" /></FormControl>
                <FormMessage role="alert" />
              </FormItem>
            )} />
            <FormField control={form.control} name="defaultCfop" render={({ field }) => (
              <FormItem>
                <FormLabel>CFOP padrão</FormLabel>
                <FormControl><Input {...field} className="h-10" inputMode="numeric" /></FormControl>
                <FormDescription>
                  Configuração do vendedor/contador para emissão. Não é orientação tributária universal.
                </FormDescription>
                <FormMessage role="alert" />
              </FormItem>
            )} />
            <FormField control={form.control} name="defaultCsosn" render={({ field }) => (
              <FormItem>
                <FormLabel>CSOSN padrão</FormLabel>
                <Select value={field.value} onValueChange={field.onChange}>
                  <FormControl>
                    <SelectTrigger className="h-10 w-full max-w-xs">
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {csosnOptions.map((code) => (
                      <SelectItem key={code} value={code}>{code}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormDescription>
                  Sugestão inicial por regime (MEI: 102, Simples: 101). Ajuste com seu contador.
                </FormDescription>
                <FormMessage role="alert" />
              </FormItem>
            )} />
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold">Endereço fiscal</h3>
            <div className="grid gap-5 sm:grid-cols-2">
              <FormField control={form.control} name="street" render={({ field }) => (
                <FormItem className="sm:col-span-2">
                  <FormLabel>Logradouro</FormLabel>
                  <FormControl><Input {...field} className="h-10" /></FormControl>
                  <FormMessage role="alert" />
                </FormItem>
              )} />
              <FormField control={form.control} name="number" render={({ field }) => (
                <FormItem>
                  <FormLabel>Número</FormLabel>
                  <FormControl><Input {...field} className="h-10" /></FormControl>
                  <FormMessage role="alert" />
                </FormItem>
              )} />
              <FormField control={form.control} name="complement" render={({ field }) => (
                <FormItem>
                  <FormLabel>Complemento</FormLabel>
                  <FormControl><Input {...field} className="h-10" /></FormControl>
                  <FormMessage role="alert" />
                </FormItem>
              )} />
              <FormField control={form.control} name="neighborhood" render={({ field }) => (
                <FormItem>
                  <FormLabel>Bairro</FormLabel>
                  <FormControl><Input {...field} className="h-10" /></FormControl>
                  <FormMessage role="alert" />
                </FormItem>
              )} />
              <FormField control={form.control} name="city" render={({ field }) => (
                <FormItem>
                  <FormLabel>Cidade</FormLabel>
                  <FormControl><Input {...field} className="h-10" /></FormControl>
                  <FormMessage role="alert" />
                </FormItem>
              )} />
              <FormField control={form.control} name="state" render={({ field }) => (
                <FormItem>
                  <FormLabel>UF</FormLabel>
                  <FormControl><Input {...field} className="h-10 max-w-24" maxLength={2} /></FormControl>
                  <FormMessage role="alert" />
                </FormItem>
              )} />
              <FormField control={form.control} name="postalCode" render={({ field }) => (
                <FormItem>
                  <FormLabel>CEP</FormLabel>
                  <FormControl><Input {...field} className="h-10" inputMode="numeric" /></FormControl>
                  <FormMessage role="alert" />
                </FormItem>
              )} />
              <FormField control={form.control} name="municipalityCode" render={({ field }) => (
                <FormItem>
                  <FormLabel>Código IBGE do município</FormLabel>
                  <FormControl><Input {...field} className="h-10" inputMode="numeric" /></FormControl>
                  <FormDescription>Obrigatório para emissão (7 dígitos).</FormDescription>
                  <FormMessage role="alert" />
                </FormItem>
              )} />
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold">Certificado digital A1</h3>
            {profile?.certificate.present && (
              profile.certificate.structuralValidation === "inspection_failed" ? (
                <Alert variant="destructive">
                  <AlertTitle>Não foi possível reinspecionar o certificado</AlertTitle>
                  <AlertDescription>
                    O arquivo A1 está salvo, mas a validação estrutural falhou nesta leitura.
                    Reenvie o certificado com a senha correta antes de emitir NF-e.
                  </AlertDescription>
                </Alert>
              ) : profile.certificate.matchesProfileCnpj === false ? (
                <Alert variant="destructive">
                  <AlertTitle>CNPJ do certificado diverge do perfil</AlertTitle>
                  <AlertDescription>
                    CNPJ no certificado: {profile.certificate.subjectCnpj ?? "não identificado"}.
                    Envie um A1 emitido para o mesmo CNPJ do perfil fiscal.
                  </AlertDescription>
                </Alert>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Certificado estruturalmente válido
                  {profile.certificate.validTo
                    ? ` até ${new Date(profile.certificate.validTo).toLocaleDateString("pt-BR")}`
                    : ""}
                  {profile.certificate.subjectCnpj
                    ? ` · CNPJ no certificado: ${profile.certificate.subjectCnpj}`
                    : ""}
                  . A cadeia de confiança da AC não é validada neste cadastro.
                </p>
              )
            )}
            <div className="grid gap-5 sm:grid-cols-2">
              <FormItem>
                <FormLabel htmlFor="certificate-file">Arquivo .pfx / .p12</FormLabel>
                <Input
                  key={certificateInputKey}
                  id="certificate-file"
                  type="file"
                  accept=".pfx,.p12,application/x-pkcs12"
                  className="h-10"
                  onChange={(event) => setCertificateFile(event.target.files?.[0] ?? null)}
                />
                <FormDescription>
                  A extensão sozinha não basta: o servidor verifica bytes, senha, chave e certificado.
                  {certificateFile ? ` Selecionado: ${certificateFile.name}` : ""}
                </FormDescription>
              </FormItem>
              <FormField control={form.control} name="certificatePassword" render={({ field }) => (
                <FormItem>
                  <FormLabel>Senha do certificado</FormLabel>
                  <FormControl>
                    <Input {...field} type="password" autoComplete="new-password" className="h-10" />
                  </FormControl>
                  <FormMessage role="alert" />
                </FormItem>
              )} />
            </div>
          </div>

          <Alert>
            <AlertTitle>Alíquota de margem</AlertTitle>
            <AlertDescription>
              A alíquota padrão usada nos cálculos de margem permanece em Preferências gerais.
              Este formulário não duplica esse percentual.
            </AlertDescription>
          </Alert>

          <Alert>
            <AlertTitle>Focus NFe</AlertTitle>
            <AlertDescription>
              Salvar o certificado aqui não registra o emissor na Focus. O cadastro no provedor e a emissão
              de NF-e serão feitos na etapa de notas fiscais (T13).
            </AlertDescription>
          </Alert>

          {serverError && <p className="text-sm text-destructive" role="alert">{serverError}</p>}
          <Button className="h-10 justify-self-start" type="submit">
            {save.isPending ? "Salvando…" : "Salvar perfil fiscal"}
          </Button>
        </fieldset>
      </form>
    </Form>
  );
}

export function FiscalProfileForm({ sessionId }: { sessionId: string }) {
  const profile = useQuery({
    queryKey: fiscalQueryKey(sessionId),
    queryFn: ({ signal }) => requestApi<FiscalProfilePublic | null>(endpoint, {
      signal,
      headers: { [sessionIdentityHeader]: sessionId },
    }),
    retry: (count, error) => count < 1 && !(error instanceof ApiRequestError && error.status < 500),
  });
  const error = profile.error instanceof ApiRequestError ? profile.error : null;

  return (
    <Card className="max-w-3xl [--card-spacing:--spacing(5)] sm:[--card-spacing:--spacing(6)]">
      <CardHeader>
        <h2 className="text-lg font-semibold">Configuração fiscal</h2>
        <CardDescription>
          Cadastre o perfil MEI ou Simples Nacional usado na emissão de NF-e.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <FiscalGuide />
        {profile.isPending ? (
          <p className="text-muted-foreground" role="status">Carregando perfil fiscal…</p>
        ) : error?.status === 409 ? (
          <SessionChangedNotice error={error} />
        ) : error?.status === 401 ? (
          <div className="space-y-3">
            <p className="text-destructive" role="alert">{apiRequestErrorMessage(profile.error)}</p>
            <Button asChild variant="outline"><Link href="/login">Entrar</Link></Button>
          </div>
        ) : profile.error ? (
          <div className="space-y-3">
            <p className="text-destructive" role="alert">{apiRequestErrorMessage(profile.error)}</p>
            <Button onClick={() => void profile.refetch()} variant="outline">Tentar novamente</Button>
          </div>
        ) : (
          <FiscalForm key={sessionId} profile={profile.data ?? null} sessionId={sessionId} />
        )}
      </CardContent>
    </Card>
  );
}
