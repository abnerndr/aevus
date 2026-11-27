import forge from "node-forge";

export function buildPkcs12Fixture({
  password = "senha-a1-teste",
  cnpj = "11222333000181",
  notBefore = new Date(Date.now() - 86_400_000),
  notAfter = new Date(Date.now() + 86_400_000 * 365),
}: {
  password?: string;
  cnpj?: string;
  notBefore?: Date;
  notAfter?: Date;
} = {}) {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = "01";
  cert.validity.notBefore = notBefore;
  cert.validity.notAfter = notAfter;
  const attrs = [
    { name: "commonName", value: `CNPJ:${cnpj}` },
    { name: "organizationName", value: "Aevus Fixture" },
    { name: "countryName", value: "BR" },
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());

  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], password, {
    algorithm: "3des",
    generateLocalKeyId: true,
    friendlyName: "aevus-test",
  });
  return Buffer.from(forge.asn1.toDer(p12).getBytes(), "binary");
}
