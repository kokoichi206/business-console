import { expect, test } from "@playwright/test";

test("日別人数の取得と更新は本人だけに許可する", async ({ request }) => {
  const url = "/api/analytics/audience";
  expect((await request.get(url)).status()).toBe(200);
  const headers = { "Cf-Access-Jwt-Assertion": "agent" };
  expect((await request.get(url, { headers })).status()).toBe(403);
  expect((await request.post(url, { headers, data: {} })).status()).toBe(403);
  expect(
    (
      await request.post(url, {
        headers: { Origin: "https://example.org" },
        data: {},
      })
    ).status(),
  ).toBe(403);
});
test("利用者の推移は欠測を飛び越さず同じゲームの前日と 7 日前だけを比較する", async ({
  page,
}) => {
  const history = [1, 6, 8].map((n) => ({
    day: "2026-12-0" + n,
    fetched: Date.parse("2026-12-09T12:00:00+09:00"),
    payload: {
      site: { active: 100, total: 140 },
      returning: n === 8 ? { active: 20, total: 25 } : null,
      firstSession: null,
      players: { active: 30, total: 36 },
      games: [
        {
          path: "/demo",
          active: 20,
          total: 25,
          unionYesterday: 40,
          unionWeekAgo: n === 8 ? 45 : null,
        },
        {
          path: "/sample",
          active: 10,
          total: 14,
          unionYesterday: null,
          unionWeekAgo: 29,
        },
      ],
    },
  }));
  await page.route("**/api/analytics/audience", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: history })
      : route.fulfill({ status: 502 }),
  );
  await page.goto("/games");
  await page.getByRole("button", { name: "DAU・再訪" }).click();
  await expect(page).toHaveURL(/gamesView=audience/);
  const values = page.locator(".audience figcaption b");
  await expect(values).toHaveText([
    "100 人",
    "20.0%",
    "25 人",
    "20 人",
    "—",
    "20.0%",
  ]);
  await page.getByRole("button", { name: "/sample" }).click();
  await expect(values).toHaveText([
    "100 人",
    "20.0%",
    "14 人",
    "10 人",
    "—",
    "—",
  ]);
  await page.getByRole("slider", { name: "利用者の表示日" }).press("ArrowLeft");
  await expect(values).toHaveText(Array<string>(6).fill("—"));
  await page.getByRole("slider").press("End");
  await page.getByRole("button", { name: "DAU と再訪を更新" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "日別の利用者を取得できませんでした。",
  );
  await expect(values.nth(2)).toHaveText("14 人");
  for (const width of [320, 1040]) {
    await page.setViewportSize({ width, height: 850 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.goBack();
  await expect(
    page.getByRole("button", { name: "行動", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});
