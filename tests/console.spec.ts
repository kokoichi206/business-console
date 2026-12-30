import { Buffer } from "node:buffer";
import { test, expect } from "@playwright/test";
test("本人とエージェントの権限を分離する", async ({ request }) => {
  const headers = { "Cf-Access-Jwt-Assertion": "agent" };
  expect((await request.get("/api/publications", { headers })).status()).toBe(
    403,
  );
  expect((await request.get("/agent/targets")).status()).toBe(403);
  expect((await request.post("/agent/targets", { headers })).status()).toBe(
    405,
  );
  expect((await request.get("/agent/targets", { headers })).status()).toBe(200);
  expect(
    (
      await request.post("/api/publications", {
        data: [],
        headers: { Origin: "https://example.org" },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await request.post("/api/publications", {
        data: [{ invalid: true }],
        headers: { Origin: "http://127.0.0.1:8791" },
      })
    ).status(),
  ).toBe(400);
});
test("取り込みと再読み込み", async ({ page }) => {
  await page.goto("/import");
  await page.getByRole("radio", { name: "ダーク" }).check();
  await page.locator("input[type=file]").setInputFiles([
    {
      name: "posts.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "媒体,アカウント,投稿 ID,公開日時,状態,公開 URL\nX,サンプル,abc,2026-11-01,公開,https://example.com/a",
      ),
    },
    {
      name: "metrics.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "媒体,投稿 ID,確認日時,集計対象期間,累計または期間値,指標,値,単位,備考\nX,abc,2026-11-02 10:00,,累計,Views,0,回,\nGA4,,2026-11-02 10:02,2026-11-02 JST,期間値,level_start イベント数,7,回,/demo/。",
      ),
    },
  ]);
  await page.getByText("すべて選択").click();
  await page.getByRole("button", { name: "取り込んで全体を見る" }).click();
  await expect(page.locator(".post")).toHaveCount(1);
  await expect(page.locator(".post")).toContainText("0 回");
  await page.getByLabel("集計期間").selectOption("3");
  await expect(page).toHaveURL(/hours=3/);
  await page.reload();
  await expect(page.locator("figure svg rect")).toHaveCount(1);
  await expect(page.getByRole("radio", { name: "ダーク" })).toBeChecked();
  for (const width of [1440, 375, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const viewport = await page.evaluate(() => {
      const root = document.documentElement;
      return {
        content: root.scrollWidth,
        available: root.getBoundingClientRect().width,
      };
    });
    expect(viewport.content).toBe(viewport.available);
    await expect(page.locator("header .line")).toHaveCSS("height", "44px");
  }
});
test("タブ内での確認では実績を送信しない", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") writes.push(r.url());
  });
  await page.goto("/import");
  await page.locator("input[type=file]").setInputFiles({
    name: "posts.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "媒体,アカウント,投稿 ID,公開日時,状態,公開 URL\nX,一時表示,preview,2026-11-01,公開,https://example.com/sample",
    ),
  });
  await page.getByText("全件をこのタブで確認").click();
  await expect(page.locator(".post")).toContainText("一時表示");
  await page.getByText("確認を終了").click();
  await expect(page.locator("main")).not.toContainText("一時表示");
  expect(writes).toEqual([]);
});
test("タブ切り替えと履歴移動で文書と公開記録を再取得しない", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (
      r.resourceType() === "document" ||
      r.url().endsWith("/api/publications")
    )
      requests.push(new URL(r.url()).pathname);
  });
  await page.goto("/");
  await expect(page.locator(".loading")).toHaveCount(0);
  const nav = page.getByRole("navigation");
  for (const name of ["SNS・記事", "動画", "ゲーム", "取り込み", "全体"]) {
    const link = nav.getByRole("link", { name });
    await link.click();
    await expect(link).toHaveAttribute("aria-current", "page");
  }
  await page.goBack();
  await expect(page).toHaveURL(/\/import$/);
  await page.goForward();
  await expect(nav.getByText("全体")).toHaveAttribute("aria-current", "page");
  expect(requests).toEqual(["/", "/api/publications"]);
});
test("ゲームの分析は本人に限定し異なるサイトからの更新を拒否する", async ({
  request,
}) => {
  const headers = { "Cf-Access-Jwt-Assertion": "agent" };
  expect((await request.get("/api/analytics", { headers })).status()).toBe(403);
  expect((await request.get("/agent/analytics", { headers })).status()).toBe(
    404,
  );
  expect(
    (
      await request.post("/api/analytics/sync", {
        headers: { Origin: "https://example.org" },
        data: {},
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await request.post("/api/analytics/launch", {
        headers: { Origin: "http://127.0.0.1:8791" },
        data: { path: "/demo", launched: 999999999999999 },
      })
    ).status(),
  ).toBe(400);
});
test("比較の時間範囲と流入経路を切り替える", async ({ page }) => {
  const when = Date.parse("2026-11-02T12:00:00+09:00");
  const game = "/demo";
  await page.route("**/api/analytics", (route) =>
    route.fulfill({
      json: {
        days: [
          {
            day: "2026-11-02",
            fetched: when + 12 * 3600000,
            points: [
              [when, game, "Direct", 3],
              [when + 4 * 3600000, "/alpha", "Direct", 1],
              [when + 4 * 3600000, game, "Organic Search", 7],
            ],
          },
          { day: "2026-11-01", fetched: when + 12 * 3600000, points: [] },
        ],
        launches: [{ path: game, launched: when }],
        started: null,
        running: false,
        error: null,
      },
    }),
  );
  await page.goto("/games?window=3");
  const table = page.getByRole("table", { name: "ゲーム別の開始回数" });
  const row = table.locator(".game-entry").filter({ hasText: game });
  const header = table.getByRole("columnheader", { name: "開始回数" });
  await expect(header).toHaveAttribute("aria-sort", "descending");
  await header.getByRole("button").click();
  await expect(table.getByRole("rowheader").first()).toHaveText("/alpha");
  await table.locator(".game-entry").first().locator("td").first().click();
  await expect(page.locator("#game-detail h3")).toHaveText("/alpha");
  await row.getByRole("button").press("Enter");
  await expect(page.locator("#game-detail h3")).toHaveText(game);
  await expect(page.locator(".trend .point-count")).toHaveCount(3);
  await expect(row.locator("b")).toHaveText("7");
  await expect(page.getByText("Organic Search")).toBeVisible();
  await page.getByRole("button", { name: "公開後", exact: true }).click();
  await expect(row.locator("b")).toHaveText("3");
  await expect(page.getByText("Direct")).toBeVisible();
  await page.getByRole("button", { name: "6 時間", exact: true }).click();
  await page.reload();
  await expect(row.locator("b")).toHaveText("10");
  await expect(header).toHaveAttribute("aria-sort", "ascending");
  const all = table.getByRole("row").filter({ hasText: "全期間" });
  await expect(all.locator("b")).toHaveText("1");
  await all.getByRole("button").click();
  await expect(page.getByText("日別の開始回数")).toBeVisible();
  await expect(page.locator("#game-detail input")).toBeHidden();
  await expect(
    page.getByRole("img", { name: /11\/01 に 0 回、11\/02 に 1 回/ }),
  ).toBeVisible();
  await page.setViewportSize({ width: 320, height: 720 });
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.getBoundingClientRect().width,
    ),
  ).toBe(true);
});

test("同期の送信前に切断した場合は古い実績を読み直しても失敗を表示する", async ({
  page,
}) => {
  let reads = 0;
  await page.route("**/api/analytics", (route) => {
    reads++;
    return route.fulfill({
      json: {
        days: [],
        launches: [],
        running: false,
        started: null,
        error: null,
      },
    });
  });
  await page.route("**/api/analytics/sync", (route) => route.abort());
  await page.goto("/games");
  const sync = page.getByRole("button", { name: "ゲームの実績を更新" });
  await sync.click();
  await expect.poll(() => reads, { timeout: 10000 }).toBeGreaterThan(1);
  await expect(page.getByRole("alert")).toContainText("更新に失敗しました");
  await expect(sync).toBeEnabled();
});

test("手動更新を拒否された後に別の同期が完了しても警告を残す", async ({
  page,
}) => {
  let reads = 0;
  await page.route("**/api/analytics", (route) => {
    reads++;
    return route.fulfill({
      json: {
        days: [],
        launches: [],
        running: reads === 2,
        started: reads === 1 ? null : 1000,
        error: null,
      },
    });
  });
  await page.route("**/api/analytics/sync", (route) =>
    route.fulfill({ status: 403 }),
  );
  await page.goto("/games");
  const sync = page.getByRole("button", { name: "ゲームの実績を更新" });
  await sync.click();
  await expect.poll(() => reads, { timeout: 10000 }).toBeGreaterThan(2);
  await expect(sync).toBeEnabled();
  await expect(page.getByRole("alert")).toContainText("更新に失敗しました");
});
test("表示中に接続設定が解除されたら更新失敗と未接続を表示する", async ({
  page,
}) => {
  let connected = true;
  await page.route("**/api/analytics", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(
        connected
          ? {
              days: [],
              launches: [],
              running: false,
              started: null,
              error: null,
            }
          : null,
      ),
    }),
  );
  await page.route("**/api/analytics/sync", (route) => {
    connected = false;
    return route.fulfill({ status: 503 });
  });
  await page.goto("/games");
  await page.getByRole("button", { name: "ゲームの実績を更新" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "更新に失敗しました。Google アナリティクスは未接続です。",
  );
});

test("サイトごとの集計期間を保持して権限エラー時も他方の実績を表示する", async ({
  page,
  request,
}) => {
  expect(
    (
      await request.get("/api/sites", {
        headers: { "Cf-Access-Jwt-Assertion": "agent" },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await request.post("/api/sites/sync", {
        headers: { Origin: "https://example.org" },
        data: {},
      })
    ).status(),
  ).toBe(403);
  const fetched = Date.parse("2026-12-30T01:00:00+09:00");
  await page.route("**/api/sites", (r) =>
    r.fulfill({
      json: [
        {
          id: "blog",
          failed: false,
          snapshot: {
            fetched,
            rows: [
              ["2026-12-29", "page_view", 7],
              ["2026-12-30", "page_view", 3],
            ],
          },
        },
        {
          id: "shop",
          failed: true,
          snapshot: { fetched, rows: [["2026-12-29", "select_item", 2]] },
        },
      ],
    }),
  );
  await page.goto("/sites");
  const blog = page.getByRole("table", { name: "はてなブログ" });
  await expect(blog.getByRole("cell")).toHaveText("10");
  await expect(
    page.getByRole("table", { name: "ひとり素材店" }).getByRole("cell"),
  ).toHaveText("2");
  await expect(page.getByRole("alert")).toContainText("前回の実績");
  await page.getByRole("button", { name: "今日" }).click();
  await page.reload();
  await expect(blog.getByRole("cell")).toHaveText("3");
  await page.setViewportSize({ width: 320, height: 740 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
test("監視の集計は本人と専用エージェントの読み取りだけに限定する", async ({
  request,
}) => {
  const headers = { "Cf-Access-Jwt-Assertion": "agent" };
  for (const name of ["game-monitor", "booth-monitor"]) {
    expect((await request.get("/api/" + name)).status()).toBe(200);
    expect((await request.get("/api/" + name, { headers })).status()).toBe(403);
    expect((await request.get("/agent/" + name)).status()).toBe(403);
    expect((await request.get("/agent/" + name, { headers })).status()).toBe(
      200,
    );
    expect((await request.post("/agent/" + name, { headers })).status()).toBe(
      405,
    );
  }
});

test("Google 連携の情報と操作を本人だけに限定する", async ({
  request,
  page,
}) => {
  const headers = { "Cf-Access-Jwt-Assertion": "agent" };
  expect((await request.get("/api/google", { headers })).status()).toBe(403);
  expect((await request.get("/agent/google", { headers })).status()).toBe(404);
  expect(
    (
      await request.post("/api/google/remove", {
        headers: { Origin: "https://example.org" },
        data: { service: "youtube", id: "a" },
      })
    ).status(),
  ).toBe(403);
  await page.goto("/connections");
  await expect(page.getByText("Google の認証設定が必要です。")).toBeVisible();
});
test("接続先を分けて日別値と通貨と更新失敗を狭い画面にも表示する", async ({
  page,
}) => {
  const start = "2026-11-01",
    end = "2026-11-28";
  const accounts = [
    {
      name: "動画の例",
      id: "a",
      service: "youtube",
      zone: "America/Los_Angeles",
      fetched: 10,
      attempted: 20,
      report: {
        service: "youtube",
        start,
        end,
        rows: [{ day: start, views: 12345, minutes: 30, gained: 3, lost: 1 }],
      },
    },
    {
      name: "広告の例",
      id: "b",
      service: "adsense",
      zone: "Asia/Tokyo",
      fetched: 10,
      attempted: 10,
      report: {
        service: "adsense",
        currency: "JPY",
        start,
        end,
        rows: [
          {
            day: end,
            domain: "example.com",
            earnings: 12.345,
            views: 34,
            clicks: 0,
          },
        ],
      },
    },
  ];
  await page.route("**/api/google", (route) =>
    route.fulfill({ json: { configured: true, accounts } }),
  );
  await page.goto("/connections");
  await expect(page.getByRole("alert")).toContainText("前回");
  await expect(page.getByRole("article").first()).toContainText("12,345");
  await expect(page.getByRole("article").last()).toContainText("JPY");
  await expect(
    page.getByRole("cell", { name: "12.345", exact: true }),
  ).toBeVisible();
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    await page
      .getByRole("radio", { name: width === 390 ? "ライト" : "ダーク" })
      .check();
    const layout = await page.evaluate(() => ({
      content: document.documentElement.scrollWidth,
      available: document.documentElement.getBoundingClientRect().width,
    }));
    expect(layout.content).toBe(layout.available);
  }
});
