import type { DateOverride } from "./availability";

export type BitCalendarSeedEntry = Required<Pick<DateOverride, "startDate" | "endDate" | "startMinute" | "endMinute" | "title" | "kind">>;

/**
 * BIT Mesra academic breaks, gazetted holidays and campus events (Dec 2026 – Dec 2027).
 * On these dates, the music room is opened all day (00:00–24:00 IST), including weekdays.
 */
export const BIT_MESRA_CALENDAR_2026_2027: BitCalendarSeedEntry[] = [
  // Winter Vacation — full month of December 2026
  { startDate: "2026-12-01", endDate: "2026-12-31", kind: "vacation", title: "Winter Vacation (December)", startMinute: 0, endMinute: 1440 },

  // Spring 2027 pre-semester break & holidays
  { startDate: "2027-01-01", endDate: "2027-01-01", kind: "holiday", title: "New Year's Day", startMinute: 0, endMinute: 1440 },
  { startDate: "2027-01-02", endDate: "2027-01-04", kind: "vacation", title: "Winter Break (Pre-Semester)", startMinute: 0, endMinute: 1440 },
  { startDate: "2027-01-14", endDate: "2027-01-15", kind: "holiday", title: "Makar Sankranti / Sohrai", startMinute: 0, endMinute: 1440 },
  { startDate: "2027-01-26", endDate: "2027-01-26", kind: "holiday", title: "Republic Day", startMinute: 0, endMinute: 1440 },
  { startDate: "2027-01-30", endDate: "2027-02-01", kind: "event", title: "Annual Athletic Meet", startMinute: 0, endMinute: 1440 },
  { startDate: "2027-02-11", endDate: "2027-02-11", kind: "holiday", title: "Basant Panchami", startMinute: 0, endMinute: 1440 },
  { startDate: "2027-03-06", endDate: "2027-03-06", kind: "holiday", title: "Maha Shivaratri", startMinute: 0, endMinute: 1440 },
  { startDate: "2027-03-10", endDate: "2027-03-10", kind: "holiday", title: "Eid-ul-Fitr", startMinute: 0, endMinute: 1440 },
  { startDate: "2027-03-22", endDate: "2027-03-24", kind: "holiday", title: "Holi", startMinute: 0, endMinute: 1440 },
  { startDate: "2027-03-26", endDate: "2027-03-28", kind: "event", title: "BITOTSAV 2027 & Good Friday", startMinute: 0, endMinute: 1440 },
  { startDate: "2027-04-14", endDate: "2027-04-14", kind: "holiday", title: "Dr. B. R. Ambedkar Jayanti", startMinute: 0, endMinute: 1440 },
  { startDate: "2027-04-15", endDate: "2027-04-15", kind: "holiday", title: "Ram Navami", startMinute: 0, endMinute: 1440 },
  { startDate: "2027-04-19", endDate: "2027-04-19", kind: "holiday", title: "Mahavir Jayanti", startMinute: 0, endMinute: 1440 },

  // 3-Month Summer Vacation (starts after Spring 2027 end-semester exams conclude May 6)
  { startDate: "2027-05-07", endDate: "2027-08-06", kind: "vacation", title: "Summer Vacation (3 Months)", startMinute: 0, endMinute: 1440 },

  // Monsoon 2027 holidays
  { startDate: "2027-08-15", endDate: "2027-08-15", kind: "holiday", title: "Independence Day", startMinute: 0, endMinute: 1440 },
  { startDate: "2027-08-17", endDate: "2027-08-17", kind: "holiday", title: "Raksha Bandhan", startMinute: 0, endMinute: 1440 },
  { startDate: "2027-08-25", endDate: "2027-08-25", kind: "holiday", title: "Janmashtami", startMinute: 0, endMinute: 1440 },
  { startDate: "2027-09-17", endDate: "2027-09-17", kind: "holiday", title: "Vishwakarma Puja", startMinute: 0, endMinute: 1440 },
  { startDate: "2027-10-02", endDate: "2027-10-02", kind: "holiday", title: "Gandhi Jayanti", startMinute: 0, endMinute: 1440 },
  { startDate: "2027-10-05", endDate: "2027-10-10", kind: "holiday", title: "Durga Puja & Dussehra", startMinute: 0, endMinute: 1440 },
  { startDate: "2027-10-28", endDate: "2027-10-30", kind: "holiday", title: "Deepawali & Govardhan Puja", startMinute: 0, endMinute: 1440 },
  { startDate: "2027-11-04", endDate: "2027-11-05", kind: "holiday", title: "Chhath Puja", startMinute: 0, endMinute: 1440 },
  { startDate: "2027-11-14", endDate: "2027-11-15", kind: "holiday", title: "Guru Nanak Jayanti & Birsa Jayanti", startMinute: 0, endMinute: 1440 },

  // Winter Vacation — full month of December 2027
  { startDate: "2027-12-01", endDate: "2027-12-31", kind: "vacation", title: "Winter Vacation (December)", startMinute: 0, endMinute: 1440 },
];
