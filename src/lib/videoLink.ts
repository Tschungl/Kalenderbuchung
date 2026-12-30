import type { LocationType } from "@prisma/client";

const VIDEO: LocationType[] = ["GOOGLE_MEET", "MS_TEAMS", "ZOOM"];

type Meeting = { meetingUrl: string | null; eventType: { locationType: LocationType; locationValue: string | null } };

/** Eine Videokonferenz ohne Link, zum Beispiel weil Zoom gestört war. Dann muss ihn der Gastgeber selbst schicken. */
export const lacksLink = ({ meetingUrl, eventType }: Meeting) => !meetingUrl && !eventType.locationValue && VIDEO.includes(eventType.locationType);
