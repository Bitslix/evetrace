import { DOOMHEIM_CORP_ID } from "@evetrace/shared";

export interface HistoryEntry {
  recordId: number;
  corporationId: number;
  startDate: Date;
}

export interface HistoryStint extends HistoryEntry {
  endDate: Date | null;
}

/**
 * Derive end dates for a character's corp history.
 * Port of `classes/characters.js#parse_corps` (original EVE Who code): end_date = next record's start_date,
 * ordered by record_id. If the character is currently biomassed (Doomheim), an open stint is
 * closed at its own start date.
 */
export function deriveEndDates(entries: HistoryEntry[], currentCorpId?: number | null): HistoryStint[] {
  const sorted = [...entries].sort((a, b) => a.recordId - b.recordId);
  return sorted.map((e, i) => {
    const next = sorted[i + 1];
    let endDate: Date | null = next ? next.startDate : null;
    if (!next && currentCorpId === DOOMHEIM_CORP_ID && e.corporationId !== DOOMHEIM_CORP_ID) {
      endDate = e.startDate;
    }
    return { ...e, endDate };
  });
}
