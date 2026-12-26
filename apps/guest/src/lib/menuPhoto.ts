import type { Schemas } from "@sunset/api-client/guest";

/**
 * The credit under a guest-facing photo - only where the licence requires one (CC BY, CC BY-SA). Same rule as
 * sunset-beach lib/menuPhoto.ts; the hotel's own photos carry no licence.
 */
export function photoCredit(item: Pick<Schemas["MenuItem"], "imagePath" | "imageCredit" | "imageLicense">): string | null {
  const license = item.imageLicense?.trim() ?? "";
  if (!item.imagePath || !/^cc[\s-]*by(?![a-z])/i.test(license)) return null;
  const credit = item.imageCredit?.trim();
  return credit ? `Photo: ${credit}, ${license}` : `Photo: ${license}`;
}
