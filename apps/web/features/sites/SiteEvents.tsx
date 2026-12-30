import { RefreshButton } from "../../components/RefreshButton.tsx";
import { SiteTable } from "./SiteTable.tsx";
import { useEffect, useState } from "react";
import {
  siteReports,
  type SiteReport,
} from "@business-console/contracts/site-events";
import { Choice } from "../../components/Choice.tsx";
async function read() {
  const response = await fetch("/api/sites", { redirect: "error" });
  if (!response.ok) throw Error();
  const json: unknown = await response.json();
  return siteReports.parse(json);
}
export function SiteEvents({
  query,
  filter,
}: {
  query: URLSearchParams;
  filter: (k: string, v: string) => void;
}) {
  const [reports, setReports] = useState<SiteReport[]>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void read()
      .then(setReports)
      .catch(() => setFailed(true));
  }, []);
  async function update() {
    setBusy(true);
    try {
      const res = await fetch("/api/sites/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        redirect: "error",
      });
      const latest = await read();
      setReports(latest);
      setFailed(!res.ok && !latest.some((r) => r.failed));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  const days = [1, 7, 28].find((n) => String(n) === query.get("days")) ?? 28;
  if (!failed && !reports)
    return <div className="loading" aria-label="サイトを読み込み中" />;
  if (reports?.length === 0) return null;
  return (
    <section className="sites">
      <div className="line">
        <h2>サイトのイベント</h2>
        <RefreshButton
          target="サイトの実績"
          busy={busy}
          onClick={() => void update()}
        />
      </div>
      {failed && <p role="alert">サイトの実績を取得できませんでした。</p>}
      <Choice
        name="集計日数"
        choices={[
          ["1", "今日"],
          ["7", "7 日"],
          ["28", "28 日"],
        ]}
        value={String(days)}
        onChange={(v) => filter("days", v)}
      />
      <div className="site-pair">
        {reports?.map((report) => (
          <SiteTable
            key={report.id}
            report={report}
            days={days}
            sort={query.get(report.id + "Sort")}
            change={(v) => filter(report.id + "Sort", v)}
          />
        ))}
      </div>
    </section>
  );
}
