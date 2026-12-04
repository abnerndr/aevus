export type ProductDimensions = { lengthCm: number; widthCm: number; heightCm: number };

export type FiscalAddress = {
  street: string;
  number: string;
  neighborhood: string;
  city: string;
  state: string;
  postalCode: string;
  municipalityCode: string;
  complement?: string;
};
