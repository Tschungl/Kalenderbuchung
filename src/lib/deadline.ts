/** Bis dahin können Kunden selbst absagen und verschieben. Fürs eigene Team gilt die Frist nicht. */
export const changeDeadline = (b: { startTime: Date; eventType: { changeNoticeMin: number } }) =>
  new Date(b.startTime.getTime() - b.eventType.changeNoticeMin * 60_000);
