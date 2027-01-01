import {
  dayInZone,
  calendarDay,
  type CalendarDay,
} from "@business-console/contracts/time";
import { z } from "zod";
import { get } from "./googleGet.ts";
import {
  videoId,
  videoStats,
  upload,
  retention,
  videoPeriod,
  type Comparison,
  type VideoStats,
  type Upload,
  type VideoWindow,
} from "@business-console/contracts/google";

const api = "https://www.googleapis.com/youtube/v3/";
const channel = z.object({
  items: z.tuple([
    z.object({
      id: z.string(),
      contentDetails: z.object({
        relatedPlaylists: z.object({ uploads: z.string() }),
      }),
    }),
  ]),
});
const playlist = z.object({
  items: z.array(
    z.object({
      contentDetails: z.object({ videoId }),
      status: z.object({ privacyStatus: z.string() }),
    }),
  ),
});
const details = z.object({
  items: z.array(
    z.object({
      id: videoId,
      snippet: z.object({
        channelId: z.string(),
        title: z.string(),
        publishedAt: z.iso.datetime(),
      }),
      status: z.object({ privacyStatus: z.string() }),
      contentDetails: z.object({ duration: z.iso.duration() }),
    }),
  ),
});
function seconds(duration: string) {
  const parts = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(
    duration,
  );
  if (!parts) throw Error("Unexpected duration");
  const [, days = "0", h = "0", m = "0", s = "0"] = parts;
  return +days * 86400 + +h * 3600 + +m * 60 + +s;
}
async function publicUploads(id: string, token: string) {
  const {
    items: [owner],
  } = channel.parse(
    await get(new URL(api + "channels?part=contentDetails&mine=true"), token),
  );
  if (owner.id !== id) throw Error("Different channel");
  const url = new URL(
    api + "playlistItems?part=contentDetails,status&maxResults=50",
  );
  url.searchParams.set(
    "playlistId",
    owner.contentDetails.relatedPlaylists.uploads,
  );
  const { items } = playlist.parse(await get(url, token));
  const ids = items
    .filter((i) => i.status.privacyStatus === "public")
    .map((i) => i.contentDetails.videoId);
  if (!ids.length) return [];
  const videos = new URL(api + "videos?part=snippet,status,contentDetails");
  videos.searchParams.set("id", ids.join(","));
  const list = details.parse(await get(videos, token));
  return list.items
    .filter(
      (v) => v.status.privacyStatus === "public" && v.snippet.channelId === id,
    )
    .map((v) =>
      upload.parse({
        id: v.id,
        title: v.snippet.title,
        published: v.snippet.publishedAt,
        pacificDay: dayInZone(
          new Date(v.snippet.publishedAt),
          "America/Los_Angeles",
        ),
        duration: seconds(v.contentDetails.duration),
      }),
    )
    .sort((a, b) => b.published.localeCompare(a.published));
}
const metrics =
  "views,engagedViews,averageViewDuration,averageViewPercentage,likes,comments,shares,subscribersGained,subscribersLost";
const response = z.object({
  columnHeaders: z.array(z.object({ name: z.string() })),
  rows: z.array(z.array(z.unknown())).default([]),
});
async function query(
  id: string,
  token: string,
  startDate: CalendarDay,
  endDate: CalendarDay,
  dimensions: string,
  columns: string,
  ids: string[],
) {
  const url = new URL("https://youtubeanalytics.googleapis.com/v2/reports");
  url.search = new URLSearchParams({
    ids: "channel==" + id,
    startDate,
    endDate,
    dimensions,
    metrics: columns,
    filters: "video==" + ids.join(","),
    maxResults: "200",
  }).toString();
  const { columnHeaders, rows } = response.parse(await get(url, token));
  if (
    columnHeaders.map((h) => h.name).join(",") !== dimensions + "," + columns ||
    rows.some((r) => r.length !== columnHeaders.length)
  )
    throw Error("Unexpected columns");
  return rows;
}
async function stats(
  id: string,
  token: string,
  start: CalendarDay,
  end: CalendarDay,
  uploads: Upload[],
) {
  const ids = uploads.map((v) => v.id);
  const rows = await query(
    id,
    token,
    start,
    end,
    "video,creatorContentType",
    metrics,
    ids,
  );
  return rows.map(
    ([
      video,
      format,
      views,
      engaged,
      seconds,
      percentage,
      likes,
      comments,
      shares,
      gained,
      lost,
    ]) =>
      videoStats.parse({
        id: video,
        format,
        views,
        engaged,
        seconds,
        percentage,
        likes,
        comments,
        shares,
        gained,
        lost,
      }),
  );
}
export async function fetchComparison(
  id: string,
  token: string,
  start: CalendarDay,
  end: CalendarDay,
): Promise<Comparison> {
  const uploads = await publicUploads(id, token);
  if (!uploads.length) return { uploads, through: null, stats: [] };
  // 指標の組み合わせによって反映日が違うため、同じ指標で最終観測日を確認する。
  const days = await query(
    id,
    token,
    start,
    end,
    "day",
    metrics,
    uploads.map((v) => v.id),
  );
  const through =
    days
      .map((row) => calendarDay.parse(row[0]))
      .sort()
      .at(-1) ?? null;
  return {
    uploads,
    through,
    stats: through ? await stats(id, token, start, through, uploads) : [],
  };
}
export async function comparePublished(
  id: string,
  token: string,
  start: CalendarDay,
  comparison: Comparison,
  window: Exclude<VideoWindow, "recent">,
) {
  const periods = new Map<
    CalendarDay,
    { end: CalendarDay; videos: Upload[] }
  >();
  for (const video of comparison.uploads) {
    const range = videoPeriod(video, window, start, comparison.through);
    if (!range) continue;
    const list = periods.get(range.start) ?? { end: range.end, videos: [] };
    list.videos.push(video);
    periods.set(range.start, list);
  }
  const result: VideoStats[] = [];
  for (const [from, { end, videos }] of periods) {
    result.push(...(await stats(id, token, from, end, videos)));
  }
  return result;
}
export async function retentionByVideo(
  id: string,
  token: string,
  start: CalendarDay,
  end: CalendarDay,
  video: string,
) {
  return retention.parse(
    await query(
      id,
      token,
      start,
      end,
      "elapsedVideoTimeRatio",
      "audienceWatchRatio",
      [video],
    ),
  );
}
