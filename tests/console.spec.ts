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
