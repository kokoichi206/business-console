import { z } from "zod";
const label = z.string().trim().min(1).max(120);
const instant = z.iso.datetime({ offset: true });
const date = z.iso.date();
export const publication = z.strictObject({
  channel: z.enum(["X", "note", "YouTube", "Pinterest", "Web", "itch.io"]),
  target: label,
  id: label,
  published: z.union([date, instant]),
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
        at: instant,
        value: z.number().nonnegative(),
        unit: label,
      }),
    )
    .max(250),
});
export type Publication = z.infer<typeof publication>;
export const batch = z.array(publication).min(1).max(100);
export const records = z.array(publication);
export const key = (post: { channel: string; id: string }) =>
  JSON.stringify([post.channel, post.id]);
