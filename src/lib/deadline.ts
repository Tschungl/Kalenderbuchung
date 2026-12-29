const HOUR = 3_600_000;

/** Bis dahin können Kunden selbst absagen und verschieben. Fürs eigene Team gilt die Frist nicht. */
export const changeDeadline = (b: { startTime: Date; eventType: { changeNoticeMin: number } }) =>
  new Date(b.startTime.getTime() - b.eventType.changeNoticeMin * 60_000);

type Request = { createdAt: Date; startTime: Date };

/** Bis dahin muss eine Anfrage beantwortet sein: eine Stunde vor dem Termin, bei kurzfristigen auf halber Strecke. */
export const requestDeadline = ({ createdAt, startTime }: Request) =>
  new Date(startTime.getTime() - Math.min(HOUR, (startTime.getTime() - createdAt.getTime()) / 2));

/** Dann werden die Gastgeber an eine offene Anfrage erinnert: nach einem Tag, bei kurzer Frist zur Halbzeit. */
export const requestReminderAt = (request: Request) => {
  const asked = request.createdAt.getTime();
  return new Date(asked + Math.min(24 * HOUR, (requestDeadline(request).getTime() - asked) / 2));
};
