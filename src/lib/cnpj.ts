const cnpjBodyPattern = /^[0-9A-Z]{12}\d{2}$/;

export function normalizeCnpj(value: string) {
  return value.replace(/[.\-\/\s]/g, "").toUpperCase();
}

function checkDigit(base: string) {
  let sum = 0;
  let weight = 2;
  for (let index = base.length - 1; index >= 0; index -= 1) {
    sum += (base.charCodeAt(index) - 48) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const remainder = sum % 11;
  return remainder < 2 ? 0 : 11 - remainder;
}

export function isValidCnpj(value: string) {
  const normalized = normalizeCnpj(value);
  if (!cnpjBodyPattern.test(normalized)) return false;
  const base = normalized.slice(0, 12);
  const expected = `${checkDigit(base)}${checkDigit(base + String(checkDigit(base)))}`;
  return normalized.slice(12) === expected;
}
