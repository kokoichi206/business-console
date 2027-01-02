import {
  preset,
  refreshPause,
  type Definition,
  type RefreshPause,
} from "@business-console/contracts/bi";
export const frequencyLabels = {
  15: "15 分ごと",
  60: "1 時間ごと",
  1440: "毎日",
};
const minutes = ["06", "21", "36", "51"];
const dailySlots = Array.from({ length: 24 }, (_, hour) =>
  minutes.map((minute) => String(hour).padStart(2, "0") + ":" + minute),
).flat();
function hasSlot({ cycle, start, end }: RefreshPause) {
  return (cycle === "day" ? dailySlots : minutes).some((t) =>
    start < end ? t < start || t >= end : t >= end && t < start,
  );
}
export function pauseLabel(p: RefreshPause) {
  const wrap = p.end < p.start;
  return p.cycle === "day"
    ? "毎日 " + p.start + "〜" + (wrap ? "翌 " : "") + p.end + "（日本時間）"
    : "毎時 " + p.start + " 分〜" + (wrap ? "翌時 " : "") + p.end + " 分";
}
type Frequency = Definition["frequency"];
export function RefreshSettings({
  frequency,
  pause,
  change,
}: {
  frequency: Frequency;
  pause: RefreshPause | undefined;
  change: (frequency: Frequency, pause: RefreshPause | undefined) => void;
}) {
  const valid = refreshPause.safeParse(pause);
  return (
    <div className="bi-refresh">
      <label>
        グラフの自動更新
        <select
          value={frequency}
          onChange={(e) => {
            const next = preset.shape.frequency.parse(Number(e.target.value));
            change(next, next === 0 ? undefined : pause);
          }}
        >
          <option value="0">手動のみ</option>
          {Object.entries(frequencyLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {frequency > 0 && (
        <>
          <label>
            自動更新の休止時間
            <select
              value={pause?.cycle ?? "none"}
              onChange={(e) => {
                const value = e.target.value;
                change(
                  frequency,
                  value === "day"
                    ? { cycle: "day", start: "00:00", end: "07:00" }
                    : value === "hour"
                      ? { cycle: "hour", start: "00", end: "10" }
                      : undefined,
                );
              }}
            >
              <option value="none">休止なし</option>
              <option value="day">毎日（日本時間）</option>
              <option value="hour">毎時（分指定）</option>
            </select>
          </label>
          {pause && (
            <>
              <div className="bi-pause">
                {(["start", "end"] as const).map((field) => {
                  const name = field === "start" ? "休止開始" : "再開";
                  const value = pause[field];
                  const update = (next: string) =>
                    change(frequency, { ...pause, [field]: next });
                  return (
                    <label key={field}>
                      {name}
                      {pause.cycle === "day" ? (
                        <input
                          type="time"
                          value={value}
                          onChange={(e) => update(e.target.value)}
                        />
                      ) : (
                        <select
                          value={value}
                          onChange={(e) => update(e.target.value)}
                        >
                          {Array.from({ length: 60 }, (_, i) => {
                            const minute = String(i).padStart(2, "0");
                            return (
                              <option key={minute} value={minute}>
                                {minute} 分
                              </option>
                            );
                          })}
                        </select>
                      )}
                    </label>
                  );
                })}
              </div>
              {valid.success ? (
                hasSlot(valid.data) ? (
                  <small>
                    {pauseLabel(valid.data)} は自動更新を休止します。
                  </small>
                ) : (
                  <p role="alert">
                    すべての確認時刻が休止時間に含まれるため、自動更新されません。
                  </p>
                )
              ) : (
                <p role="alert">
                  休止開始と再開に異なる時刻を指定してください。
                </p>
              )}
            </>
          )}
          <small>毎時 {minutes.join("・")} 分に更新対象を確認します。</small>
        </>
      )}
      <small>
        元データの取り込みは続きます。手動の「更新」はいつでも使えます。
      </small>
    </div>
  );
}
