import { z } from "zod";
import { day } from "@business-console/contracts/analytics";
import type {
  Account,
  Service,
  Report,
} from "@business-console/contracts/google";
import type { GoogleSource } from "@business-console/db";

async function get(url: URL, token: string) {
  const res = await fetch(url, {
    headers: { Authorization: "Bearer " + token },
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw Error("Google HTTP " + res.status);
  const json: unknown = await res.json();
  return json;
}
const channel = z.object({
  id: z.string().regex(/^UC[\w-]{22}$/),
  snippet: z.object({ title: z.string() }),
});
const publisher = z.object({
  name: z.string().regex(/^accounts\/pub-\d+$/),
  displayName: z.string().optional(),
  timeZone: z.object({ id: z.string() }),
});
export async function availableAccounts(service: Service, token: string) {
  const accounts: Account[] = [];
  const youtube = service === "youtube";
  const url = new URL(
    youtube
      ? "https://www.googleapis.com/youtube/v3/channels?mine=true&part=snippet&maxResults=50"
      : "https://adsense.googleapis.com/v2/accounts",
  );
  let next: string | undefined;
  do {
    if (next) url.searchParams.set("pageToken", next);
    const data = await get(url, token);
    const paging = z
      .object({ nextPageToken: z.string().optional() })
      .parse(data);
    next = paging.nextPageToken;
    if (youtube) {
      const { items } = z
        .object({ items: channel.array().default([]) })
        .parse(data);
      for (const item of items)
        accounts.push({
          service,
          id: item.id,
          name: item.snippet.title,
          zone: "America/Los_Angeles",
        });
    } else {
      const { accounts: items } = z
        .object({ accounts: publisher.array().default([]) })
        .parse(data);
      for (const item of items)
        accounts.push({
          service,
          id: item.name.slice("accounts/".length),
          name: item.displayName ?? item.name,
          zone: item.timeZone.id,
        });
    }
  } while (next);
  return accounts;
}

function period(zone: string, now: number) {
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const before = (n: number) =>
    new Date(Date.parse(today) - n * day).toISOString().slice(0, 10);
  return { start: before(28), end: before(1) };
}
const header = <T extends string>(name: T) =>
  z.object({ name: z.literal(name) });
const count = z.int().nonnegative();
const videoDays = z.object({
  columnHeaders: z.tuple([
    header("day"),
    header("views"),
    header("estimatedMinutesWatched"),
    header("subscribersGained"),
    header("subscribersLost"),
  ]),
  rows: z.tuple([z.iso.date(), count, count, count, count]).array().default([]),
});
const cell = z.object({ value: z.string() }).transform((c) => c.value);
const amount = cell
  .pipe(z.string().regex(/^-?\d+(\.\d+)?$/))
  .transform(Number)
  .pipe(z.number());
const clicks = amount.pipe(count);
const adDays = z.object({
  headers: z.tuple([
    header("DATE"),
    header("DOMAIN_NAME"),
    header("ESTIMATED_EARNINGS").extend({
      currencyCode: z.string().regex(/^[A-Z]{3}$/),
    }),
    header("PAGE_VIEWS"),
    header("CLICKS"),
  ]),
  totalMatchedRows: z.string().regex(/^\d+$/).transform(Number).default(0),
  rows: z
    .object({
      cells: z.tuple([cell.pipe(z.iso.date()), cell, amount, clicks, clicks]),
    })
    .array()
    .default([]),
  warnings: z.array(z.string()).max(0).optional(),
});
export async function fetchReport(
  { service, id, zone }: Pick<GoogleSource, "service" | "id" | "zone">,
  token: string,
  now: number,
): Promise<Report> {
  const { start, end } = period(zone, now);
  if (service === "youtube") {
    const url = new URL("https://youtubeanalytics.googleapis.com/v2/reports");
    url.search = new URLSearchParams({
      ids: "channel==" + id,
      startDate: start,
      endDate: end,
      dimensions: "day",
      metrics:
        "views,estimatedMinutesWatched,subscribersGained,subscribersLost",
      sort: "day",
    }).toString();
    const { rows } = videoDays.parse(await get(url, token));
    return {
      service,
      start,
      end,
      rows: rows.map(([day, views, minutes, gained, lost]) => ({
        day,
        views,
        minutes,
        gained,
        lost,
      })),
    };
  }
  const url = new URL(
    "https://adsense.googleapis.com/v2/accounts/" + id + "/reports:generate",
  );
  const p = url.searchParams;
  for (const [key, date] of [
    ["startDate", start],
    ["endDate", end],
  ] as const) {
    date
      .split("-")
      .forEach((v, i) =>
        p.set(key + "." + ["year", "month", "day"][i], String(Number(v))),
      );
  }
  for (const dimension of ["DATE", "DOMAIN_NAME"])
    p.append("dimensions", dimension);
  for (const metric of ["ESTIMATED_EARNINGS", "PAGE_VIEWS", "CLICKS"])
    p.append("metrics", metric);
  const { rows, headers, totalMatchedRows } = adDays.parse(
    await get(url, token),
  );
  if (rows.length !== totalMatchedRows) throw Error("Partial AdSense report");
  return {
    service,
    start,
    end,
    currency: headers[2].currencyCode,
    rows: rows.map(({ cells: [day, domain, earnings, views, clicks] }) => ({
      day,
      domain,
      earnings,
      views,
      clicks,
    })),
  };
}
