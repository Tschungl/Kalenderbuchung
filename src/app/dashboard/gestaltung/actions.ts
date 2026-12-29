"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { BUTTON_STYLES, FONT_STYLES, PAGE_THEMES } from "@/lib/branding";
import { db } from "@/lib/db";
import { formAction } from "@/lib/formAction";
import { decodeLogo, saveLogo } from "@/lib/logo";
import { requireManager } from "@/lib/session";

const BrandingSchema = z.object({
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  /** Neues Bild als data:-Adresse, „entfernen“ oder leer (bleibt) */
  logo: z.string().max(600_000).optional(),
  welcomeTitle: z.string().trim().max(120).optional(),
  welcomeText: z.string().trim().max(2000).optional(),
  confirmationText: z.string().trim().max(1000).optional(),
  fontStyle: z.enum(Object.keys(FONT_STYLES) as [keyof typeof FONT_STYLES]),
  buttonStyle: z.enum(Object.keys(BUTTON_STYLES) as [keyof typeof BUTTON_STYLES]),
  pageTheme: z.enum(Object.keys(PAGE_THEMES) as [keyof typeof PAGE_THEMES]),
  language: z.enum(["DE", "EN", "BROWSER"]),
  salutation: z.enum(["SIE", "DU"]),
});

export const updateBranding = formAction(async (formData: FormData) => {
  const { org } = await requireManager();
  const data = BrandingSchema.parse(Object.fromEntries(formData));
  const image = data.logo && data.logo !== "entfernen" ? decodeLogo(data.logo) : null;
  await db.organization.update({
    where: { id: org.id },
    data: {
      brandColor: data.brandColor,
      logoUrl: image ? await saveLogo(org.id, image) : data.logo ? null : undefined,
      welcomeTitle: data.welcomeTitle || null,
      welcomeText: data.welcomeText || null,
      confirmationText: data.confirmationText || null,
      fontStyle: data.fontStyle,
      buttonStyle: data.buttonStyle,
      pageTheme: data.pageTheme,
      language: data.language === "BROWSER" ? null : data.language,
      salutation: data.salutation,
    },
  });
  if (data.logo === "entfernen") await db.organizationLogo.deleteMany({ where: { organizationId: org.id } });
  revalidatePath("/dashboard", "layout");
  revalidatePath(`/${org.slug}`, "layout");
});
