import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { UserError } from "@/lib/formAction";

/** Der Browser verkleinert Logos vor dem Hochladen auf 256 × 256 Punkte und macht PNG daraus (siehe LogoField). */
const MAX_BYTES = 400_000;
const MAX_SIDE = 1024;
const PNG_START = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const DATA_URL = "data:image/png;base64,";

/** Nimmt nur echte PNG-Bilder an. SVG und HTML könnten Skripte enthalten. */
export function decodeLogo(dataUrl: string): Buffer<ArrayBuffer> {
  const data = Buffer.from(dataUrl.startsWith(DATA_URL) ? dataUrl.slice(DATA_URL.length) : "", "base64");
  if (data.length > MAX_BYTES) throw new UserError("Das Logo ist zu groß.", "The logo is too large.");
  const isPng = data.length > 24 && data.subarray(0, 8).equals(PNG_START) && data.toString("latin1", 12, 16) === "IHDR";
  if (!isPng || data.readUInt32BE(16) > MAX_SIDE || data.readUInt32BE(20) > MAX_SIDE) {
    throw new UserError("Dieses Bild lässt sich nicht als Logo verwenden.", "This image can’t be used as a logo.");
  }
  return data;
}

/** Speichert das Logo und liefert die Adresse für Organization.logoUrl */
export async function saveLogo(organizationId: string, data: Buffer<ArrayBuffer>) {
  const version = createHash("sha256").update(data).digest("hex").slice(0, 16);
  await db.organizationLogo.upsert({
    where: { organizationId },
    create: { organizationId, version, data },
    update: { version, data },
  });
  return `/api/logo/${organizationId}/${version}`;
}
