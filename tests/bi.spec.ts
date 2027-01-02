import { card, page as boardPage } from "@business-console/contracts/bi";
import { test, expect } from "@playwright/test";
test("BI は保存結果だけを読み込み小画面でも条件を複製できる", async ({
  page,
  request,
}) => {
  expect(
    (
      await request.get("/api/bi/cards", {
        headers: { "Cf-Access-Jwt-Assertion": "agent" },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await request.post("/api/bi/save", {
        headers: { Origin: "https://example.org" },
        data: {},
      })
    ).status(),
  ).toBe(403);
  await page.setViewportSize({ width: 375, height: 800 });
  const paths: string[] = [];
  await page.route("**/api/bi/**", (route) => {
    paths.push(new URL(route.request().url()).pathname);
    return route.fulfill({
      json: {
        categories: ["検証"],
        tags: [],
        autoTags: [],
        hasStream: false,
        total: 1,
        cards: [
          {
            id: "example",
            revision: "one",
            tags: [],
            definition: {
              board: "検証",
              title: "閲覧数",
              source: "html",
              measure: "requests",
              chart: "line",
              group: "time",
              grain: "day",
              days: 7,
              frequency: 60,
              event: "",
              path: "",
              country: "",
              channel: "",
              denominator: "",
              limit: 10,
            },
            result: [
              { label: "2026-01-01", value: 20 },
              { label: "2026-01-02", value: 12 },
            ],
            through: null,
            updated: 1,
            attempted: 2,
            failure: "取得失敗",
            running: false,
          },
        ],
      },
    });
  });
  await page.goto("/");
  const panel = page.getByRole("article");
  await expect(panel.getByRole("img")).toBeVisible();
  expect(
    await panel
      .locator("footer")
      .evaluate(
        (f) =>
          f.previousElementSibling !== null &&
          f.getBoundingClientRect().top >=
            f.previousElementSibling.getBoundingClientRect().bottom,
      ),
  ).toBe(true);
  await expect(panel).toContainText("取得失敗");
  expect(paths).toEqual(["/api/bi/cards"]);
  await panel.getByText("更新・編集・履歴").click();
  await panel.getByText("複製").click();
  await expect(page.getByLabel("グラフ名")).toHaveValue("閲覧数 のコピー");
  await expect(page.getByText("保存して実行")).toBeEnabled();
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(375);
});

test("旧全体からも BI を開き前日の速報を隠して切り替える", async ({ page }) => {
  await page.route("**/api/bi/cards", (route) =>
    route.fulfill({
      json: {
        categories: ["分析"],
        tags: ["GA4", "速報"],
        autoTags: [],
        hasStream: true,
        total: 1,
        cards:
          route.request().method() === "POST"
            ? []
            : [
                {
                  id: "today",
                  revision: "one",
                  tags: [],
                  definition: {
                    board: "分析",
                    title: "本日の開始",
                    source: "stream",
                    measure: "events",
                    group: "time",
                    grain: "half",
                    days: 1,
                    frequency: 15,
                    event: "start",
                    path: "",
                    channel: "",
                    country: "",
                    denominator: "",
                    limit: 10,
                    chart: "number",
                  },
                  result: [{ label: "期間全体", value: 987 }],
                  through: "2020-01-01 23:59",
                  updated: 1,
                  attempted: 1,
                  failure: null,
                  running: false,
                },
              ],
      },
    }),
  );
  await page.goto("/overview");
  const toggle = page.getByRole("checkbox", { name: /今日の速報/ });
  await expect(toggle).toBeChecked();
  await expect(page.getByRole("article")).toContainText("本日のデータ待ち");
  await expect(page.getByRole("article")).not.toContainText("987");
  await toggle.uncheck();
  await expect(page.getByRole("article")).toHaveCount(0);
  await toggle.check();
  await expect(page.getByRole("article")).toHaveCount(1);
});

test("再集計せずに 2 つのタブにグラフを置き詳細と再読み込みで選択を保つ", async ({
  page,
  request,
  baseURL,
}) => {
  const headers = { Origin: String(baseURL) };
  const definition = {
    board: "サンプル",
    title: "経路別の表示",
    source: "html",
    measure: "requests",
    chart: "line",
    group: "time",
    grain: "day",
    days: 7,
    frequency: 0,
    event: "",
    path: "",
    country: "",
    channel: "",
    denominator: "",
    limit: 10,
  };
  const rows = async () => {
    const raw: unknown = await (await request.get("/api/bi/cards")).json();
    return boardPage.parse(raw).cards;
  };
  for (const tag of ["不正、区切り", "すべて", definition.board]) {
    const invalid = await request.post("/api/bi/save", {
      headers,
      data: { definition, tags: [tag] },
    });
    expect(invalid.status()).toBe(400);
  }
  const created = await request.post("/api/bi/save", {
    headers,
    data: { definition },
  });
  expect(created.ok()).toBe(true);
  const raw: unknown = await created.json();
  const { id } = card.pick({ id: true }).parse(raw);
  try {
    const writes: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && !r.url().endsWith("/api/bi/cards"))
        writes.push(new URL(r.url()).pathname);
    });
    await page.setViewportSize({ width: 320, height: 850 });
    await page.goto("/bi");
    const panel = page
      .getByRole("article")
      .filter({ hasText: definition.title });
    await panel.getByText("更新・編集・履歴").click();
    await panel.getByRole("button", { name: "編集" }).click();
    const tagGroup = page.getByRole("group", { name: "グラフのタグ" });
    await tagGroup.getByRole("button", { name: "SNS" }).click();
    await tagGroup.getByRole("button", { name: "サンプル" }).click();
    await tagGroup.getByRole("button", { name: "ゲーム" }).click();
    await page.getByRole("button", { name: "保存（再集計なし）" }).click();
    await expect(panel).toContainText("SNS / ゲーム");
    const saved = (await rows()).find((row) => row.id === id);
    expect(saved?.tags).toEqual(["ゲーム"]);
    expect(saved?.definition).toEqual({ ...definition, board: "SNS" });
    expect(saved?.attempted).toBeNull();
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });

    const detail = page.getByRole("link", { name: "X 投稿", exact: true });
    await detail.click();
    await expect(page).toHaveURL(/view=social/);
    await page.getByRole("link", { name: "分析ボードに戻る" }).click();
    await expect(button("SNS")).toHaveAttribute("aria-pressed", "true");
    await button("ゲーム").click();
    await expect(detail).toHaveCount(0);
    await expect(panel).toBeVisible();
    await button("この端末の初期表示にする").click();
    await page.reload();
    await expect(button("SNS")).toHaveAttribute("aria-pressed", "false");
    await expect(button("ゲーム")).toHaveAttribute("aria-pressed", "true");
    await expect(panel).toBeVisible();
    await button("すべて").click();
    await expect(detail).toBeVisible();
    expect(
      await page.evaluate(() => document.body.scrollWidth),
    ).toBeLessThanOrEqual(320);
    expect(writes).toEqual(["/api/bi/save"]);
  } finally {
    const current = (await rows()).find((row) => row.id === id);
    expect(
      (
        await request.post("/api/bi/delete", {
          headers,
          data: { id, revision: current?.revision },
        })
      ).status(),
    ).toBe(204);
  }
});

test("表示中のページの速報だけを確認してページ移動後は停止する", async ({
  page,
  request,
  baseURL,
}) => {
  const headers = { Origin: String(baseURL) };
  const keys: { id: string; revision: string }[] = [];
  try {
    for (let i = 0; i < 9; i++) {
      const res = await request.post("/api/bi/save", {
        headers,
        data: {
          definition: {
            board: "ページ検証",
            title: "指標 " + i,
            source: i === 0 ? "stream" : "events",
            measure: "events",
            chart: "number",
            group: "time",
            grain: "day",
            days: 1,
            frequency: 0,
            event: "",
            path: "",
            country: "",
            channel: "",
            denominator: "",
            limit: 10,
          },
        },
      });
      expect(res.ok()).toBe(true);
      const raw: unknown = await res.json();
      keys.push(card.pick({ id: true, revision: true }).parse(raw));
    }
    const paths: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/bi/")) paths.push(new URL(r.url()).pathname);
    });
    await page.clock.install();
    await page.goto("/bi");
    await expect(page.getByRole("article")).toHaveCount(8);
    const changes = page.waitForResponse("**/api/bi/changes");
    await page.clock.fastForward(61000);
    const res = await changes;
    expect(res.request().postDataJSON()).toEqual([
      {
        ...keys[0],
        updated: null,
        attempted: null,
        failure: null,
        running: false,
      },
    ]);
    const delta: unknown = await res.json();
    expect(card.array().parse(delta)).toEqual([]);
    await page.getByRole("button", { name: "次のページ" }).click();
    await expect(page.getByRole("article")).toHaveCount(1);
    await expect(page.getByRole("article")).toContainText("指標 8");
    await page.clock.fastForward(121000);
    await page.getByRole("button", { name: "前のページ" }).click();
    await expect(page.getByRole("article")).toHaveCount(8);
    expect(paths).toEqual([
      "/api/bi/cards",
      "/api/bi/changes",
      "/api/bi/cards",
      "/api/bi/cards",
    ]);
    await page.route("**/api/bi/run", (route) =>
      route.fulfill({ status: 204 }),
    );
    await page.getByRole("button", { name: /グラフを追加/ }).click();
    await page.getByRole("button", { name: "項目から作成" }).click();
    await page.getByRole("button", { name: "ページ検証" }).click();
    await page.getByLabel("グラフ名").fill("追加した指標");
    const saved = page.waitForResponse("**/api/bi/save");
    await page.getByRole("button", { name: "保存して実行" }).click();
    const created: unknown = await (await saved).json();
    keys.push(card.pick({ id: true, revision: true }).parse(created));
    await expect(
      page.getByRole("article").filter({ hasText: "追加した指標" }),
    ).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(2);
  } finally {
    for (const data of keys)
      expect(
        (await request.post("/api/bi/delete", { headers, data })).status(),
      ).toBe(204);
  }
});
test("入力 SQL は公開前に書き込みと複文を拒否し D1 の許可した投稿データだけを読める", async ({
  request,
  baseURL,
}) => {
  const owner = { Origin: String(baseURL) };
  const q = {
    board: "SNS",
    title: "検証",
    source: "d1",
    frequency: 0,
    chart: "bar",
    sql: "SELECT '例' AS label, 12 AS value",
  };
  const send = (data: unknown, headers: Record<string, string> = owner) =>
    request.post("/api/bi/preview", { data, headers });
  for (const source of ["d1", "bigquery"]) {
    for (const sql of [
      "UPDATE demo SET n=42",
      "DELETE FROM demo",
      "DROP TABLE demo",
      "WITH x AS (SELECT 1) DELETE FROM demo",
      "SELECT 1; SELECT 2",
      "PRAGMA query_only=OFF",
      "SELECT 1; UPDATE demo SET n=2",
      "SELECT 1\0; DROP TABLE demo",
      "INSERT INTO demo VALUES (1)",
    ]) {
      const def = { ...q, source, sql };
      const multi = {
        title: q.title,
        board: q.board,
        source: "series",
        chart: "line",
        interval: 60,
        frequency: 0,
        series: [
          {
            source: "d1",
            axis: "left",
            name: "正常",
            sql: "SELECT '2027-01-01', 2",
          },
          { source, axis: "right", name: "拒否", sql },
        ],
      };
      expect((await send(multi)).status()).toBe(400);
      expect(
        (
          await request.post("/api/bi/save", {
            headers: owner,
            data: { definition: multi },
          })
        ).status(),
      ).toBe(400);
      expect((await send(def)).status()).toBe(400);
      expect(
        (
          await request.post("/api/bi/save", {
            headers: owner,
            data: { definition: def },
          })
        ).status(),
      ).toBe(400);
    }
  }
  expect(
    (await send(q, { ...owner, "Cf-Access-Jwt-Assertion": "agent" })).status(),
  ).toBe(403);
  expect(
    (
      await send(q, { ...owner, "Cf-Access-Jwt-Assertion": "publisher" })
    ).status(),
  ).toBe(403);
  expect((await send(q, { Origin: "https://example.org" })).status()).toBe(403);
  const res = await send(q);
  expect(res.status(), await res.text()).toBe(200);
  const actual: unknown = await res.json();
  expect(actual).toEqual({
    data: [{ label: "例", value: 12 }],
    through: null,
    bytes: 0,
  });
  for (const sql of [
    "SELECT * FROM social_accounts",
    "SELECT * FROM bi_queries",
    "SELECT * FROM social_posts",
    "SELECT * FROM snapshot",
    "SELECT 1,2,3",
  ]) {
    expect((await send({ ...q, sql })).status()).toBe(422);
  }
  const result = await send({
    ...q,
    sql: "WITH a AS (SELECT id, impression_count FROM posts) SELECT COUNT(*) FROM a LEFT JOIN samples USING (id);",
  });
  expect(result.status(), await result.text()).toBe(200);
});
test("SQL をプレビューして D1 のグラフを保存し再表示しても実行しない", async ({
  page,
  request,
  baseURL,
}) => {
  const headers = { Origin: String(baseURL) };
  const paths: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/bi/run") || r.url().endsWith("/api/bi/preview"))
      paths.push(new URL(r.url()).pathname);
  });
  await page.goto("/bi");
  await page.getByRole("button", { name: "SNS", exact: true }).click();
  await page.getByRole("button", { name: /グラフを追加/ }).click();
  await expect(
    page.getByRole("button", { name: "D1 投稿実績" }),
  ).toHaveAttribute("aria-pressed", "true");
  const sql = page.getByRole("textbox", { name: "SQL", exact: true });
  await page.getByRole("button", { name: "例を挿入" }).click();
  await expect(sql).toHaveValue(/FROM posts/);
  await sql.fill("DELETE FROM demo");
  const execute = page.getByRole("button", { name: "SQL を実行" });
  await expect(execute).toBeDisabled();
  await sql.fill("SELECT 'サンプル' AS label, 42 AS value");
  await execute.click();
  await expect(page.getByText("プレビュー · 1 件")).toBeVisible();
  await page.getByLabel("グラフ名").fill("検証用のグラフ");
  await page.getByLabel("新しいタグ").fill("テスト");
  await page.getByRole("button", { name: "追加", exact: true }).click();
  await expect(page.getByRole("button", { name: "テスト" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.setViewportSize({ width: 320, height: 920 });
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(320);
  const save = page.waitForResponse("**/api/bi/save");
  await page.getByRole("button", { name: "保存して実行" }).click();
  const raw: unknown = await (await save).json();
  const data = card.pick({ id: true, revision: true }).parse(raw);
  try {
    await expect(page.getByRole("article")).toContainText("42");
    await page.reload();
    await page.getByRole("button", { name: "テスト" }).click();
    await expect(page.getByRole("article")).toContainText("42");
    expect(paths).toEqual(["/api/bi/preview", "/api/bi/run"]);
  } finally {
    expect(
      (await request.post("/api/bi/delete", { headers, data })).status(),
    ).toBe(204);
  }
});

test("プロダクトと SNS に時刻を揃えたグラフを置き、軸の変更と閲覧で再実行しない", async ({
  page,
  request,
  baseURL,
}) => {
  const calls: string[] = [];
  page.on("request", (r) => {
    if (/\/(preview|run)$/.test(r.url())) calls.push(new URL(r.url()).pathname);
  });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto("/bi");
  await button("アプリ").click();
  await button("＋ グラフを追加").click();
  await button("複数系列").click();
  await button("X・GA4・Cloudflare の例を挿入").click();
  await expect(page.getByText(/BigQuery 2 本/)).toBeVisible();
  await button("Cloudflare HTML 配信").click();
  page.on("dialog", (d) => d.accept());
  await button("この系列を外す").click();
  await button("X 表示増分").click();
  const sql = page.getByLabel("SQL", { exact: true });
  await sql.fill(
    "SELECT '2027-01-01 10:00', 0 UNION ALL SELECT '2027-01-01 12:00', 12",
  );
  await button("GA4 プレイ開始").click();
  await page.getByRole("combobox", { name: "データソース" }).selectOption("d1");
  await sql.fill("DELETE FROM posts");
  await expect(button("全系列を実行")).toBeDisabled();
  await sql.fill("SELECT '2027-01-01T03:00:00Z', 3");
  await button("全系列を実行").click();
  await expect(page.getByText("プレビュー · 3 件")).toBeVisible();
  await page.getByText("集計値を見る").click();
  await expect(page.locator("tbody tr").nth(0).locator("td")).toHaveText([
    "0",
    "—",
  ]);
  await expect(page.locator("tbody tr").nth(1).locator("td")).toHaveText([
    "—",
    "—",
  ]);
  await expect(page.locator("tbody tr").nth(2).locator("td")).toHaveText([
    "12",
    "3",
  ]);
  await page.setViewportSize({ width: 320, height: 940 });
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await page.getByLabel("グラフ名").fill("観測テスト");
  await button("SNS").click();
  const save = page.waitForResponse("**/api/bi/save");
  await button("保存して実行").click();
  const saved: unknown = await (await save).json();
  let key = card.pick({ id: true, revision: true }).parse(saved);
  try {
    const panel = page.getByRole("article").filter({ hasText: "観測テスト" });
    await expect(panel.getByRole("img")).toBeVisible();
    await page.reload();
    await button("SNS").click();
    await expect(panel).toContainText("アプリ / SNS");
    await panel.getByText("更新・編集・履歴").click();
    await button("編集").click();
    await page.getByLabel("縦軸").selectOption("right");
    await page.getByLabel("系列名").fill("表示増分");
    const edit = page.waitForResponse("**/api/bi/save");
    await button("保存（再集計なし）").click();
    const edited: unknown = await (await edit).json();
    key = card.pick({ id: true, revision: true }).parse(edited);
    await expect(panel).toContainText("表示増分 右軸");
    expect(calls).toEqual(["/api/bi/preview", "/api/bi/run"]);
  } finally {
    expect(
      (
        await request.post("/api/bi/delete", {
          headers: { Origin: String(baseURL) },
          data: key,
        })
      ).status(),
    ).toBe(204);
  }
});

test("再集計なしで休止時間を設定し、手動更新と休止の解除ができる", async ({
  page,
  request,
  baseURL,
}) => {
  const headers = { Origin: String(baseURL) };
  const definition = {
    board: "テスト",
    title: "更新時間",
    source: "d1",
    sql: "SELECT 42",
    chart: "number",
    frequency: 0,
  };
  const saved = await request.post("/api/bi/save", {
    headers,
    data: { definition },
  });
  const raw: unknown = await saved.json();
  let key = card.pick({ id: true, revision: true }).parse(raw);
  const calls: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/bi/run")) calls.push(r.url());
  });
  const panel = page.getByRole("article").filter({ hasText: definition.title });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  async function edit() {
    const menu = panel.getByText("更新・編集・履歴");
    if (!(await panel.getByRole("button", { name: "編集" }).isVisible()))
      await menu.click();
    await panel.getByRole("button", { name: "編集" }).click();
  }
  async function save() {
    const done = page.waitForResponse("**/api/bi/save");
    await button("保存（再集計なし）").click();
    const result: unknown = await (await done).json();
    key = card.pick({ id: true, revision: true }).parse(result);
  }
  try {
    await page.setViewportSize({ width: 320, height: 930 });
    await page.goto("/bi");
    await edit();
    const cycle = page.getByRole("combobox", { name: "自動更新の休止時間" });
    await expect(cycle).toHaveCount(0);
    await page
      .getByRole("combobox", { name: "グラフの自動更新" })
      .selectOption("15");
    await cycle.selectOption("day");
    await page.getByLabel("休止開始").fill("22:30");
    await page.getByLabel("再開").fill("22:30");
    await expect(button("保存（再集計なし）")).toBeDisabled();
    await page.getByLabel("再開").fill("22:29");
    await expect(page.getByRole("alert")).toContainText("自動更新されません");
    await page.getByLabel("再開").fill("06:30");
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(
      await page.evaluate(() => document.body.scrollWidth),
    ).toBeLessThanOrEqual(320);
    await save();
    await expect(panel).toContainText("22:30〜翌 06:30");
    await page.reload();
    await edit();
    await expect(page.getByLabel("休止開始")).toHaveValue("22:30");
    await cycle.selectOption("hour");
    await page.getByRole("combobox", { name: "休止開始" }).selectOption("51");
    await page.getByRole("combobox", { name: "再開" }).selectOption("06");
    await save();
    await expect(panel).toContainText("毎時 51 分〜翌時 06 分");
    expect(calls).toHaveLength(0);
    await panel.getByText("更新・編集・履歴").click();
    await panel.getByRole("button", { name: "更新", exact: true }).click();
    await expect(panel).toContainText("42");
    expect(calls).toHaveLength(1);
    await edit();
    await cycle.selectOption("none");
    await save();
    await expect(panel).toContainText("15 分ごと");
    await expect(panel).not.toContainText("休止");
    await expect(panel).toContainText("42");
    expect(calls).toHaveLength(1);
  } finally {
    expect(
      (await request.post("/api/bi/delete", { headers, data: key })).status(),
    ).toBe(204);
  }
});
