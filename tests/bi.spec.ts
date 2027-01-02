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

test("集計を実行せずにカテゴリーとタグを保存し、詳細と再読み込みでも絞り込みを保つ", async ({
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
  const invalid = await request.post("/api/bi/save", {
    headers,
    data: { definition, tags: ["不正、区切り"] },
  });
  expect(invalid.status()).toBe(400);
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
    await page.getByLabel("カテゴリー", { exact: true }).fill("SNS");
    await page.getByLabel("タグ（カンマ区切り）").fill("流入, 体験版、流入");
    const tagGroup = page.getByRole("group", { name: "グラフのタグ" });
    await expect(tagGroup.getByRole("button")).toHaveCount(2);
    await tagGroup.getByRole("button", { name: "#体験版 ×" }).click();
    await expect(page.getByLabel("タグ（カンマ区切り）")).toHaveValue("流入");
    await page.getByLabel("タグ（カンマ区切り）").fill("流入, 体験版、流入");
    await page.getByRole("button", { name: "保存（再集計なし）" }).click();
    await expect(panel).toContainText("#体験版");
    const saved = (await rows()).find((row) => row.id === id);
    expect(saved?.tags).toEqual(["流入", "体験版"]);
    expect(saved?.definition).toEqual({ ...definition, board: "SNS" });
    expect(saved?.attempted).toBeNull();
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await button("#流入").click();
    const detail = page.getByRole("link", { name: "X 投稿", exact: true });
    await detail.click();
    await expect(page).toHaveURL(/view=social/);
    await page.getByRole("link", { name: "分析ボードに戻る" }).click();
    await expect(button("#流入")).toHaveAttribute("aria-pressed", "true");
    await button("#体験版").click();
    await expect(detail).toHaveCount(0);
    await expect(panel).toBeVisible();
    await button("この端末の初期表示にする").click();
    await page.reload();
    await expect(button("SNS")).toHaveAttribute("aria-pressed", "true");
    await expect(button("#体験版")).toHaveAttribute("aria-pressed", "true");
    await expect(panel).toBeVisible();
    await button("すべて解除").click();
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
    await page.getByLabel("カテゴリー", { exact: true }).fill("ページ検証");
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
