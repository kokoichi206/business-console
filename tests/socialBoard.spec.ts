import { test, expect } from "@playwright/test";

test("BI は同一投稿先の実測点と経過時間別のクリック率を保存値だけで比較する", async ({
  page,
}) => {
  const time = Date.parse("2026-10-01T01:00:00Z");
  const hour = 3600000;
  const accounts = ["demo", "other"];
  const requests: string[] = [];
  await page.route("**/api/social/**", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    requests.push(req.method() + " " + url.pathname);
    const account = url.searchParams.get("account");
    const posts = Array.from(
      { length: account === "demo" ? 5 : 1 },
      (_, i) => ({
        account,
        external_key: "post-" + i,
        text: account + " 投稿 " + i,
        published: time + i * hour,
        scheduled: null,
        post_id: String(i + 1),
        latest: null,
        url: null,
        status: "published",
        next: null,
        metadata: {},
      }),
    );
    if (url.pathname.endsWith("/accounts"))
      return route.fulfill({
        json: accounts.map((a) => ({
          account: a,
          name: a,
          connected: true,
          publish: false,
          collect: true,
          expires: "2028-01-01",
        })),
      });
    if (url.pathname.endsWith("/posts")) return route.fulfill({ json: posts });
    const id = Number(url.searchParams.get("external_key")?.split("-")[1]);
    const post = posts[id];
    if (!post || !url.pathname.endsWith("/detail")) return route.abort();
    const n = account === "demo" ? 100 : 400;
    const row = (delta: number, views: number, clicks?: number) => ({
      at: post.published + delta,
      metrics: { impression_count: views, url_link_clicks: clicks },
      error: null,
    });
    return route.fulfill({
      json: {
        post,
        samples: [
          row(hour + id * 300000, n, id),
          { at: post.published + 2 * hour, error: "取得失敗", metrics: null },
          row(3 * hour, 0, 0),
          row(6 * hour, n),
          row(6 * hour + 120000, n + 20, 6),
          row(25 * hour, n * 2, 12),
        ],
      },
    });
  });
  await page.goto("/bi");
  await page.getByRole("link", { name: "X 投稿", exact: true }).click();
  await expect(page).toHaveURL(/view=social/);
  await expect(page.getByRole("img", { name: /表示回数/ })).toBeVisible();
  await page
    .getByRole("combobox", { name: "指標", exact: true })
    .selectOption("ctr");
  const table = page.getByRole("table");
  await expect(
    table.getByRole("row", { name: /1 時間/ }).getByRole("cell"),
  ).toHaveText(["0.00%", "1.00%", "—"]);
  for (const [h, reason] of [
    [3, "表示 0 回"],
    [6, "クリック数未取得"],
  ] as const) {
    const cells = table
      .getByRole("row", { name: new RegExp(h + " 時間") })
      .getByRole("cell");
    await expect(cells.locator("b")).toHaveText(["—", "—", "—"]);
    await expect(cells.locator("small")).toHaveText([reason, reason, reason]);
  }
  await expect(
    table.getByRole("row", { name: /12 時間/ }).getByRole("cell"),
  ).toHaveText(["—", "—", "—"]);
  await expect(page.getByText(/全指標で同じ観測/)).toBeVisible();
  await expect(page.locator(".trend-legend strong")).toHaveText([
    "6.00%",
    "6.00%",
    "6.00%",
  ]);
  await expect(page.getByRole("img").locator("path").first()).toHaveAttribute(
    "d",
    /^M[^L]+ M/,
  );
  const slider = page.getByRole("slider");
  await slider.press("Home");
  await expect(slider).toHaveValue("0");
  await expect(page.locator("output")).toContainText("1 時間 0 分後");
  await page.getByRole("button", { name: "24 時間", exact: true }).click();
  await expect(page.locator("output")).toContainText("6 時間 2 分後");
  await expect(page.locator("output")).toContainText("5.00%");
  await expect(
    table
      .getByRole("row", { name: /6 時間/ })
      .getByRole("cell")
      .first(),
  ).toContainText("クリック数未取得");
  await expect(page.locator(".trend-legend strong")).toHaveText([
    "5.00%",
    "5.00%",
    "5.00%",
  ]);
  await page.getByText("比較する投稿を選ぶ", { exact: false }).click();
  await page.getByRole("checkbox", { name: /post-3/ }).check();
  await expect(page.getByRole("checkbox", { name: /post-4/ })).toBeDisabled();
  await expect(page.locator(".trend-legend strong")).toHaveText([
    "5.00%",
    "5.00%",
    "5.00%",
    "5.00%",
  ]);
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await page
    .getByRole("combobox", { name: "投稿先", exact: true })
    .selectOption("other");
  await expect(page.locator(".trend-legend strong")).toHaveText(["800"]);
  await expect(page.locator(".trend-legend")).not.toContainText("demo 投稿");
  await page
    .getByRole("combobox", { name: "指標", exact: true })
    .selectOption("like_count");
  await expect(page.getByText(/この期間の実測値なし（いいね）/)).toBeVisible();
  expect([...new Set(requests)]).toEqual([
    "GET /api/social/accounts",
    "GET /api/social/posts",
    "GET /api/social/detail",
  ]);
  await page.goBack();
  await expect(page.getByRole("heading", { name: "分析ボード" })).toBeVisible();
});

test("未公開だけのページから最初の公開済み投稿を選び、追加取得失敗時も比較を維持する", async ({
  page,
}) => {
  const account = "example";
  const published = Date.UTC(2026, 10, 1);
  const post = {
    account,
    external_key: "first",
    text: "比較対象",
    published,
    scheduled: null,
    post_id: "42",
    latest: null,
    url: null,
    status: "published",
    next: null,
    metadata: {},
  };
  const pending = Array.from({ length: 50 }, (_, i) => ({
    ...post,
    external_key: "pending-" + i,
    status: "scheduled",
    post_id: null,
    published: null,
  }));
  const offsets: number[] = [];
  await page.route("**/api/social/accounts", (route) =>
    route.fulfill({
      json: [
        {
          account,
          name: "sample",
          connected: true,
          publish: false,
          collect: false,
          expires: "2028-01-01",
        },
      ],
    }),
  );
  await page.route("**/api/social/posts?*", (route) => {
    const offset = Number(
      new URL(route.request().url()).searchParams.get("offset"),
    );
    offsets.push(offset);
    if (offset === 0) return route.fulfill({ json: pending });
    if (offset === 50)
      return route.fulfill({ json: [post, ...pending.slice(1)] });
    if (offsets.length === 3) return route.fulfill({ status: 503 });
    return route.fulfill({
      json: [
        { ...post, external_key: "older", post_id: "41", text: "前の投稿" },
      ],
    });
  });
  await page.route("**/api/social/detail?*", (route) =>
    route.fulfill({
      json: {
        post,
        samples: [
          {
            at: published + 3600000,
            metrics: { impression_count: 40, url_link_clicks: 0 },
            error: null,
          },
        ],
      },
    }),
  );
  await page.goto("/bi?view=social");
  const next = page.getByRole("button", { name: "次の 50 件も読み込む" });
  await expect(next).toBeVisible();
  await expect(page.getByText(/公開済みの投稿がありません/)).toHaveCount(0);
  await next.click();
  const metric = page.getByRole("combobox", { name: "指標" });
  await metric.selectOption("ctr");
  const value = page.locator(".trend-legend strong");
  await expect(value).toHaveText("0.00%");
  await next.click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(value).toHaveText("0.00%");
  await page.getByRole("button", { name: "再試行" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByText(/比較する投稿を選ぶ/).click();
  await expect(
    page.getByRole("checkbox", { name: /前の投稿/ }),
  ).not.toBeChecked();
  await expect(value).toHaveText("0.00%");
  expect(offsets).toEqual([0, 50, 100, 100]);
});
test("手動観測は本人用 BI だけで概算とクリック率を区別する", async ({
  page,
  request,
}) => {
  expect(
    (
      await request.get("/api/bi/social-history?account=demo", {
        headers: { "Cf-Access-Jwt-Assertion": "publisher" },
      })
    ).status(),
  ).toBe(403);
  await page.route("**/api/social/accounts", (r) =>
    r.fulfill({
      json: [
        {
          account: "demo",
          name: "Demo",
          publish: false,
          collect: true,
          connected: true,
          expires: "2028-01-01",
        },
      ],
    }),
  );
  await page.route("**/api/social/posts?*", (r) => r.fulfill({ json: [] }));
  const published = Date.parse("2026-10-01T01:00:00Z");
  await page.route("**/api/bi/social-history?*", (r) =>
    r.fulfill({
      json: [
        {
          post_id: "123",
          published,
          at: published + 3600000,
          source: "x_analytics",
          resolution: "minute",
          values: {
            impression_count: {
              value: 1200,
              raw: "1.2K",
              precision: "rounded",
              unit: "回",
            },
            url_link_clicks: {
              value: 12,
              raw: "12",
              precision: "exact",
              unit: "回",
            },
          },
        },
      ],
    }),
  );
  await page.goto("/bi?view=social");
  await page.getByText(/比較する投稿を選ぶ/).click();
  await page
    .getByText(/過去の投稿 · 123/)
    .first()
    .click();
  await expect(
    page.getByText("≈ 1,200", { exact: true }).first(),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: "指標", exact: true })
    .selectOption("ctr");
  await expect(
    page.getByText("≈ 1.00%", { exact: true }).first(),
  ).toBeVisible();
  await page.getByLabel("手動観測を含む").uncheck();
  await expect(page.getByText("≈ 1.00%", { exact: true })).toHaveCount(0);
});
