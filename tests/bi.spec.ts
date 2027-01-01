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

test("旧全体からも BI を開き前日の速報を隠して切り替える", async ({ page }) => {
  await page.route("**/api/bi/cards", (route) =>
    route.fulfill({
      json: [
        {
          id: "today",
          revision: "one",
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
