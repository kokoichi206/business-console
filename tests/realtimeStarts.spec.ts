import { expect, test } from "@playwright/test";

test("ゲーム画面で 30 分の速報を更新し、失敗したら取得時刻と前回値を残す", async ({
  page,
}) => {
  await page.clock.install();
  let requests = 0;
  await page.route("**/api/analytics/realtime", (route) => {
    requests++;
    if (requests === 3) return route.fulfill({ status: 502 });
    return route.fulfill({
      json: {
        fetched: new Date(
          Date.parse("2026-12-31T00:00:00+09:00") + requests * 60000,
        ),
        counts: [2, ...Array<number>(28).fill(0), requests],
      },
    });
  });
  await page.setViewportSize({ width: 320, height: 770 });
  await page.goto("/games");
  const panel = page.getByRole("region", { name: "直近 30 分の開始速報" });
  await expect(panel).toContainText("GA4 プロパティ全体");
  await expect(panel).toContainText("3 回");
  await expect(panel.getByRole("img")).toHaveAccessibleName(
    /23:32 に 2 回、.*00:01 に 1 回/,
  );
  await page.clock.fastForward(61000);
  await expect(panel).toContainText("4 回");
  await panel.getByRole("button", { name: "開始速報を更新" }).click();
  await expect(panel).toContainText("前回の速報");
  await expect(panel).toContainText("4 回");
  await expect(panel).toContainText("00:02 取得");
  await panel.getByRole("button", { name: "開始速報を更新" }).click();
  await expect(panel).toContainText("6 回");
  await expect(panel).not.toContainText("前回の速報");
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.getBoundingClientRect().width,
    ),
  ).toBe(true);
  await page.getByRole("link", { name: "分析ボードに戻る" }).click();
  await page.getByRole("link", { name: "サイトの比較", exact: true }).click();
  await expect(panel).toHaveCount(0);
  await page.clock.fastForward(61000);
  expect(requests).toBe(4);
});
