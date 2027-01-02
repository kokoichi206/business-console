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
          row(25 * hour, n * 2, 12),
        ],
      },
    });
  });
  await page.goto("/bi");
  await page.getByRole("button", { name: "X 投稿", exact: true }).click();
  await expect(page).toHaveURL(/view=social/);
  await expect(page.getByRole("img", { name: /表示回数/ })).toBeVisible();
  await page
    .getByRole("combobox", { name: "指標", exact: true })
    .selectOption("ctr");
  const table = page.getByRole("table");
  await expect(
    table.getByRole("row", { name: /1 時間/ }).getByRole("cell"),
  ).toHaveText(["0.00%", "1.00%", "—"]);
  for (const h of [3, 6])
    await expect(
      table
        .getByRole("row", { name: new RegExp(h + " 時間") })
        .getByRole("cell"),
    ).toHaveText(["—", "—", "—"]);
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
  await expect(page.locator(".trend-legend strong")).toHaveText([
    "0.00%",
    "1.00%",
    "2.00%",
  ]);
  await page.getByText("比較する投稿を選ぶ", { exact: false }).click();
  await page.getByRole("checkbox", { name: /post-3/ }).check();
  await expect(page.getByRole("checkbox", { name: /post-4/ })).toBeDisabled();
  await expect(page.locator(".trend-legend strong")).toHaveText([
    "0.00%",
    "1.00%",
    "2.00%",
    "3.00%",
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
