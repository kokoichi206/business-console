import { z } from "zod";
import { calendarDay, jst, utcTimestamp } from "./time.ts";

const label = z.string().trim().min(1).max(120);
export const publication = z.strictObject({
  channel: z.enum(["X", "note", "YouTube", "Pinterest", "Web", "itch.io"]),
  target: label,
  id: label,
  published: z.union([calendarDay, utcTimestamp]),
  url: z
    .url({ protocol: /^https$/ })
    .max(1024)
    .refine((value) => {
      const url = new URL(value);
      return (
        !url.username &&
        !url.password &&
        (!url.search ||
          (url.hostname === "www.youtube.com" &&
            url.pathname === "/watch" &&
            /^\?v=[\w-]{11}(?:&lc=[\w.-]+)?$/u.test(url.search))) &&
        !url.hash
      );
    }),
  metrics: z
    .array(
      z.strictObject({
        name: label,
        at: utcTimestamp,
        value: z.number().nonnegative(),
        unit: label,
      }),
    )
    .max(250),
});
export type Publication = z.infer<typeof publication>;
export const batch = z.array(publication).min(1).max(100);
export function publishedJst(
  value: Publication["published"],
  format = "YYYY-MM-DD HH:mm",
) {
  return value.length === 10 ? value : jst(new Date(value)).format(format);
}

export const records = z.array(publication).transform((posts) =>
  posts
    .map((post) => ({
      post,
      published: publishedJst(post.published, "YYYY-MM-DD HH:mm:ss.SSS"),
    }))
    .sort((a, b) => b.published.localeCompare(a.published))
    .map(({ post }) => post),
);
export const key = (post: { channel: string; id: string }) =>
  JSON.stringify([post.channel, post.id]);
