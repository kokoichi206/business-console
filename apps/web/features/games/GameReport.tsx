import { RefreshButton } from "../../components/RefreshButton.tsx";
import { jst } from "@business-console/contracts/time";
import type { Snapshot } from "@business-console/contracts/analytics";
import { compare, lastFetch } from "./compare.ts";
import { GameComparison } from "./GameComparison.tsx";

export type GameUpdate =
  | ["sync", Record<string, never>]
  | ["launch", { path: string; launched: Date | null }];

export function GameReport({
  data,
  query,
  filter,
  failed,
  busy,
  update,
}: {
  data: Snapshot;
  query: URLSearchParams;
  filter: (key: string, value: string) => void;
  failed: boolean;
  busy: boolean;
  update: (...args: GameUpdate) => Promise<void>;
}) {
  const hours = [3, 6, 24].find((n) => String(n) === query.get("window")) ?? 24;
  const initial = query.get("period") === "launch";
  const list = compare(data, hours, initial);
  const selected = list.find((g) => g.path === query.get("path")) ?? list[0];
  const latest = data.days[0];
  const lastFetched = lastFetch(data.days);
  return (
    <section className="analytics">
      <div className="line">
        <h2>ゲーム別の開始回数</h2>
        <RefreshButton
          target="ゲームの実績"
          busy={busy || data.running}
          onClick={() => void update("sync", {})}
        />
      </div>
      {failed || data.error ? (
        <p role="alert">
          更新に失敗しました。
          {data.error === "Google HTTP 403"
            ? "Google アナリティクスの閲覧権限を確認してください。"
            : ""}
          {data.error?.match(/^\d{4}-/)
            ? "取得できなかった日 " + data.error
            : ""}
          {latest ? "取得済みの実績を表示しています。" : ""}
        </p>
      ) : null}
      {lastFetched && (
        <p>{jst(lastFetched).format("MM-DD HH:mm")} 取得　再挑戦を含む暫定値</p>
      )}
      {latest && !selected && <p>取得期間に開始イベントがありません。</p>}
      {selected && (
        <GameComparison {...{ list, selected, initial, hours, query, filter }}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const value = new FormData(e.currentTarget).get("launched");
              void update("launch", {
                path: selected.path,
                launched:
                  typeof value === "string" && value
                    ? new Date(value + ":00+09:00")
                    : null,
              });
            }}
          >
            <label>
              公開日時（日本時間）
              <input
                type="datetime-local"
                name="launched"
                max={jst(new Date()).format("YYYY-MM-DDTHH:mm")}
                defaultValue={
                  selected.launched
                    ? jst(selected.launched).format("YYYY-MM-DDTHH:mm")
                    : ""
                }
              />
            </label>
            <button disabled={busy || data.running}>公開日時を保存</button>
          </form>
        </GameComparison>
      )}
    </section>
  );
}
