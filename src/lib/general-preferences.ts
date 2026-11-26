import "server-only";

import { eq } from "drizzle-orm";

import { getDb } from "@/db/client";
import { userPreferences } from "@/db/schema";
import { defaultGeneralPreferences, type GeneralPreferences } from "@/schemas/general-preferences";

const preferencesSelection = {
  minimumMarginBps: userPreferences.minimumMarginBps,
  defaultTaxRateBps: userPreferences.defaultTaxRateBps,
};

export async function getGeneralPreferences(ownerId: string): Promise<GeneralPreferences> {
  const [preferences] = await getDb().select(preferencesSelection)
    .from(userPreferences)
    .where(eq(userPreferences.ownerId, ownerId))
    .limit(1);

  return preferences ?? defaultGeneralPreferences;
}

export async function saveGeneralPreferences(ownerId: string, preferences: GeneralPreferences) {
  const values = {
    minimumMarginBps: preferences.minimumMarginBps,
    defaultTaxRateBps: preferences.defaultTaxRateBps,
  };

  const [saved] = await getDb().insert(userPreferences)
    .values({ ownerId, ...values })
    .onConflictDoUpdate({
      target: userPreferences.ownerId,
      set: { ...values, updatedAt: new Date() },
    })
    .returning(preferencesSelection);

  return saved;
}
