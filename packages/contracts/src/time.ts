import dayjs from "dayjs";
import timezone from "dayjs/plugin/timezone.js";
import utc from "dayjs/plugin/utc.js";
import { z } from "zod";

dayjs.extend(utc);
dayjs.extend(timezone);

export const calendarDay = z.iso.date().brand<"CalendarDay">();
export type CalendarDay = z.infer<typeof calendarDay>;
export const jstDay = calendarDay.brand<"JstDay">();
export type JstDay = z.infer<typeof jstDay>;

export const instant = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value))
  .pipe(z.date());

// D1 の主キーと並び順の両方に使うため、同じ瞬間を同じ桁数の UTC 表記にする。
export const utcTimestamp = instant
  .transform((value) => value.toISOString())
  .brand<"UtcTimestamp">();
export type UtcTimestamp = z.infer<typeof utcTimestamp>;

export const jst = (time: Date | UtcTimestamp) =>
  dayjs.utc(time).tz("Asia/Tokyo");
export const dateKey = (time: Date) =>
  jstDay.parse(jst(time).format("YYYY-MM-DD"));
export function shifted(
  time: Date,
  amount: number,
  unit: "day" | "hour" | "minute" | "millisecond",
) {
  return dayjs.utc(time).add(amount, unit).toDate();
}

export const jstMidnight = (day: JstDay) => new Date(day + "T00:00:00+09:00");

export function dayInZone(time: Date, zone: string) {
  return calendarDay.parse(dayjs.utc(time).tz(zone).format("YYYY-MM-DD"));
}

export function addCalendarDays(date: CalendarDay, days: number) {
  return calendarDay.parse(
    dayjs.utc(date).add(days, "day").format("YYYY-MM-DD"),
  );
}
