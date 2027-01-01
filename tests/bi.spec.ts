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
      json: [
        {
          id: "example",
          revision: "one",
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
    });
  });
  await page.goto("/");
  const panel = page.getByRole("article");
  await expect(panel.getByRole("img")).toBeVisible();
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
