import { jst, type UtcTimestamp } from "@business-console/contracts/time";
import { formatCount } from "../../formatCount.ts";
import { useState } from "react";
import {
  key,
  publishedJst,
  type Publication,
} from "@business-console/contracts/publications";
const observed = (at: UtcTimestamp) =>
  jst(at).format("YYYY-MM-DD HH:mm:ss.SSS Z");
export function Posts({
  posts,
  title,
}: {
  posts: Publication[];
  title: string;
}) {
  const [limit, setLimit] = useState(6);
  if (!posts.length) return null;
  return (
    <section>
      <h2>{title}</h2>
      {posts.slice(0, limit).map((p) => {
        const latest = p.metrics.filter(
          (m, i, a) =>
            a.findIndex((x) => x.name === m.name && x.unit === m.unit) === i,
        );
        return (
          <a
            className="post"
            key={key(p)}
            href={p.url}
            target="_blank"
            rel="noreferrer"
          >
            <span>
              <strong>
                {p.url.includes("&lc=") ? "YouTube コメント" : p.channel}　
                {p.target}
              </strong>
              <small>
                {publishedJst(p.published)}　{p.id}
              </small>
            </span>
            <span className="metrics">
              {latest.map((m) => {
                const prev = p.metrics.find(
                  (x) => x.name === m.name && x.unit === m.unit && x.at < m.at,
                );
                const change = prev ? m.value - prev.value : null;
                return (
                  <span
                    title={
                      prev
                        ? observed(prev.at) + " から " + observed(m.at)
                        : observed(m.at)
                    }
                    key={m.name + m.unit}
                  >
                    {m.name}{" "}
                    <b>
                      {formatCount(m.value)} {m.unit}
                    </b>
                    {change !== null && (
                      <small>
                        前回比 {change > 0 ? "+" : ""}
                        {formatCount(change)}{" "}
                        {m.unit === "%" ? "ポイント" : m.unit}
                      </small>
                    )}
                  </span>
                );
              })}
            </span>
            <span aria-label="公開ページを開く">↗</span>
          </a>
        );
      })}
      {posts.length > limit && (
        <button onClick={() => setLimit(limit + 10)}>もっと見る</button>
      )}
    </section>
  );
}
