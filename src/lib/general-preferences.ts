import "server-only";

import { getDb } from "@/db/client";
import { defaultGeneralPreferences, type GeneralPreferences } from "@/schemas/general-preferences";

const preferencesSelection = {
  minimumMarginBps: true,
  defaultTaxRateBps: true,
} as const;

export async function getGeneralPreferences(ownerId: string): Promise<GeneralPreferences> {
  const preferences = await getDb().userPreference.findUnique({
    where: { ownerId },
    select: preferencesSelection,
  });

  return preferences ?? defaultGeneralPreferences;
}

export async function saveGeneralPreferences(ownerId: string, preferences: GeneralPreferences) {
  const values = {
    minimumMarginBps: preferences.minimumMarginBps,
    defaultTaxRateBps: preferences.defaultTaxRateBps,
  };

  return getDb().userPreference.upsert({
    where: { ownerId },
    create: { ownerId, ...values },
    update: values,
    select: preferencesSelection,
  });
}
