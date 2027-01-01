import {
  gameIntervalRequest,
  gameTrendRequest,
  trendBins,
} from "@business-console/contracts/site-events";
import { expect, test, type Page } from "@playwright/test";

const fetched = new Date("2026-12-30T12:00:00+09:00");
const rows = [
  ["/a", "level_start", 10, 3, "recent"],
  ["/a", "level_start", 12, 3, "previous"],
  ["/b", "level_start", 0, 0, "recent"],
  ["/c", "level_start", 10, 5, "recent"],
  ["/c", "invite_open", 8, 4, "recent"],
  ["/d", "custom_event", 9, 7, "previous"],
  ...Array.from({ length: 25 }, (_, i) => [
    "/demo-" + i,
    "page_view",
    i,
    i,
    "recent",
  ]),
  ...[
    "share",
    "level_end",
    "invite_complete",
    "scroll",
    "click",
    "session_start",
  ].map((name) => ["/a", name, 3, 2, "recent"]),
];

test.beforeEach(async ({ page }) => {
  await page.route("**/api/pages/games/trend", (route) => {
    const input = gameTrendRequest.parse(route.request().postDataJSON());
    const size = trendBins[input.interval] - 2;
    return route.fulfill({
      json: Array.from({ length: size }, (_, i) =>
        i === 3
          ? []
          : [
              ["/a", input.event === "level_end" ? 8 : i + 1, 1],
              ["/b", i === 0 ? 0 : 5, 0],
            ],
      ),
    });
  });
  await page.route("**/api/pages/games", (route) => {
    const input = gameIntervalRequest.parse(route.request().postDataJSON());
    return route.fulfill({
      json: {
        latest: new Date(fetched.getTime() + 8 * 60000),
        end:
          input.end ??
          (input.minutes === "1440"
            ? new Date("2026-12-30T00:00:00+09:00")
            : fetched),
        rows:
          input.minutes === "60"
            ? rows.filter(([path]) => path !== "/b")
            : rows,
      },
    });
  });
  await page.route("**/api/pages", (route) =>
    route.fulfill({
      json: [{ id: "games", rows, fetched, attempted: fetched }],
    }),
  );
});

test("直近の値で並べ替えても固定行は選択順に保ち解除した行だけ順位に戻す", async ({
  page,
}) => {
  await page.goto("/games?sort=path");
  const table = page.getByRole("table", { name: "パス別の 30 分比較" });
  const headers = table.getByRole("columnheader");
  const paths = table.getByRole("rowheader").locator("span");
  await expect(headers.nth(1)).toContainText("開始");
  await expect(headers.nth(2)).toContainText("終了");
  await expect(headers.nth(3)).toContainText("ページ表示");
  await expect(headers.nth(4)).toContainText("共有");
  await expect(paths.first()).toHaveText("/a");
  await expect(table).toContainText("前区間 12（-2）");
  const zeroRow = table.getByRole("row").filter({ hasText: "/b" });
  await expect(zeroRow.getByRole("cell").first()).toHaveText("0前区間 —");
  await expect(
    table.getByRole("button", { name: "/d 順位なし" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "表示列" }).click();
  const basic = page.getByRole("button", { name: "基本（先頭列以外）" });
  await basic.press("Space");
  await expect(headers.nth(1)).toContainText("開始");
  await expect(table.getByRole("columnheader", { name: /終了/ })).toHaveCount(
    0,
  );
  await basic.press("Space");
  await expect(headers.nth(2)).toContainText("終了");
  const button = (name: string) =>
    table.getByRole("button", { name, exact: true });
  await button("/b を固定").press("Enter");
  await expect(button("/b の固定を解除")).toBeFocused();
  await button("/a を固定").press("Space");
  await expect(paths.nth(0)).toHaveText("/b");
  await expect(paths.nth(1)).toHaveText("/a");
  await page.getByRole("button", { name: "人数", exact: true }).press("Enter");
  await expect(table.getByRole("button", { name: "/a 2 位" })).toBeVisible();
  await expect(table.getByRole("button", { name: "/b 3 位" })).toBeVisible();
  await button("/b の固定を解除").press("Enter");
  await expect(paths.nth(0)).toHaveText("/a");
  await expect(paths.nth(1)).toHaveText("/c");
  await expect(paths.nth(2)).toHaveText("/b");
  await headers.nth(1).getByRole("button").press("Enter");
  await expect(headers.nth(1)).toHaveAttribute("aria-sort", "ascending");
  await expect(paths.nth(1)).toHaveText("/b");
  await expect(paths.nth(2)).toHaveText("/c");
  await expect(paths.nth(3)).toHaveText("/d");
  await table.getByRole("button", { name: /招待の開封/ }).press("Enter");
  await expect(headers.nth(1)).toContainText("招待の開封");
  await expect(headers.nth(1)).toHaveAttribute("aria-sort", "descending");
  await expect(headers.nth(1).getByRole("button")).toBeFocused();
  await expect(page).toHaveURL(/sort=path&gamesEvent=invite_open/);
  await page.goBack();
  await expect(headers.nth(1)).toContainText("開始");
  await expect(headers.nth(1)).toHaveAttribute("aria-sort", "ascending");
  await expect(page).toHaveURL(
    /sort=path&gamesEvent=level_start&gamesOrder=asc$/,
  );
  await page.goBack();
  await expect(page).toHaveURL(/games\?sort=path$/);
  await expect(headers.nth(1)).toHaveAttribute("aria-sort", "descending");
  await page.goForward();
  await expect(headers.nth(1)).toHaveAttribute("aria-sort", "ascending");
  await headers.nth(1).getByRole("button").press("Enter");
  await expect(headers.nth(1)).toHaveAttribute("aria-sort", "descending");
});

test("開始のリンクから列見出しで並べ替えた後も固定順と解除を再読み込みで維持する", async ({
  page,
}) => {
  await page.goto("/games?gamesEvent=level_start");
  const table = page.getByRole("table", { name: "パス別の 30 分比較" });
  const paths = table.getByRole("rowheader").locator("span");
  await table.getByRole("button", { name: "/b を固定" }).click();
  await table.getByRole("button", { name: "/c を固定" }).click();
  await table.getByRole("button", { name: /招待の開封/ }).click();
  await page.reload();
  await expect(paths.nth(0)).toHaveText("/b");
  await expect(paths.nth(1)).toHaveText("/c");
  await expect(page.getByRole("combobox")).toHaveCount(0);
  await table.getByRole("button", { name: "/b の固定を解除" }).click();
  await page.reload();
  await expect(paths.first()).toHaveText("/c");
  await expect(table.getByRole("button", { name: "/b を固定" })).toBeVisible();
  await expect(
    table.getByRole("button", { name: "/c の固定を解除" }),
  ).toBeVisible();
});

for (const width of [1280, 320]) {
  test(`幅 ${width} px でリンクから開き縦横にスクロールしても見出しと固定行とパスが残る`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/games?gamesEvent=invite_open");
    const region = page.getByRole("region", {
      name: "30 分比較のスクロール領域",
    });
    const first = region.getByRole("columnheader").nth(1);
    await expect(first).toHaveAttribute("aria-sort", "descending");
    await expect(first).toContainText("招待の開封");
    await expect(region.getByRole("rowheader").first()).toContainText("/c");
    await region.focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const start = region.getByRole("columnheader").nth(2).getByRole("button");
    await expect(start).toBeFocused();
    await expect(start).toBeInViewport({ ratio: 0.98 });
    await region.getByRole("button", { name: "/c を固定" }).click();
    await region.getByRole("button", { name: "/a を固定" }).click();
    await region.evaluate((el) => el.scrollTo(0, 0));
    const position = () =>
      region.evaluate((el) => {
        const origin = el.getBoundingClientRect();
        const box = (selector: string) =>
          el.querySelector(selector)?.getBoundingClientRect();
        return {
          heading: box("thead")?.top,
          pinned: box("tbody tr")?.top,
          second: box("tbody tr:nth-child(2)")?.top,
          path: box("tbody:last-child th")?.left,
          firstVisible:
            (box("thead th:nth-child(2)")?.right ?? Infinity) <= origin.right,
          top: el.scrollTop,
          left: el.scrollLeft,
        };
      });
    const before = await position();
    expect(before.firstVisible).toBe(true);
    await region.evaluate((el) => el.scrollTo(el.scrollWidth, 350));
    const after = await position();
    expect(after.top).toBeGreaterThan(0);
    expect(after.left).toBeGreaterThan(0);
    expect(after.heading).toBe(before.heading);
    expect(after.pinned).toBe(before.pinned);
    expect(after.second).toBe(before.second);
    expect(after.path).toBe(before.path);
    await region.getByRole("columnheader").last().getByRole("button").focus();
    expect((await position()).top).toBe(after.top);
    await page.keyboard.press("Tab");
    const release = region.getByRole("button", { name: "/c の固定を解除" });
    await expect(release).toBeFocused();
    await expect(release).toBeInViewport();
    expect((await position()).left).toBe(after.left);
    expect((await position()).top).toBe(after.top);
    await page.getByRole("button", { name: "固定 2 行を折りたたむ" }).click();
    await expect(region.getByRole("rowheader")).toHaveCount(27);
    await page.getByRole("button", { name: "固定 2 行を表示" }).click();
    await expect(region.getByRole("rowheader")).toHaveCount(29);
    await page.getByRole("button", { name: "表示列" }).click();
    await page.getByRole("button", { name: "その他", exact: true }).click();
    await expect(region.getByText("custom_event")).toHaveCount(0);
    await page.getByRole("button", { name: "その他", exact: true }).click();
    await region.getByRole("button", { name: /custom_event/ }).click();
    await expect(first).toContainText("custom_event");
    await expect(region).toContainText("前区間 9");
    await expectNoOverflow(page);
  });
}
test("対象期間にないイベントのリンクでは代わりに使う列を明示する", async ({
  page,
}) => {
  await page.goto("/games?gamesEvent=missing");
  await expect(page.getByText(/「missing」.*「開始」/)).toBeVisible();
});

test("固定行が表より高い場合も最後の未固定行を操作できる", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto("/games");
  const table = page.getByRole("table", { name: "パス別の 30 分比較" });
  for (let i = 0; i < 10; i++)
    await table
      .getByRole("button", { name: /を固定$/ })
      .first()
      .press("Space");
  const region = page.getByRole("region", {
    name: "30 分比較のスクロール領域",
  });
  await region.evaluate((el) => (el.scrollTop = el.scrollHeight));
  const last = table
    .getByRole("rowheader")
    .last()
    .getByRole("button", { name: /を固定$/ });
  await last.click({ timeout: 3000 });
  await expect(
    page.getByRole("button", { name: "固定 11 行を折りたたむ" }),
  ).toBeVisible();
});

test("30 分区切りで前後に移動して期間を替えても固定した行が残る", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto("/games?gamesEvent=level_start");
  await expect(
    page.getByText("12/30 11:30〜12:00", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("前区間 12/30 11:00〜11:30")).toBeVisible();
  await expect(page.getByRole("button", { name: "次へ" })).toBeDisabled();
  await page.getByRole("button", { name: "/b を固定" }).click();
  await page.getByRole("button", { name: "/c を固定" }).click();
  await page.getByRole("button", { name: "前へ" }).click();
  await expect(
    page.getByText("12/30 11:00〜11:30", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "次へ" }).click();
  await expect(
    page.getByText("12/30 11:30〜12:00", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "1 時間", exact: true }).click();
  await expect(
    page.getByText("12/30 11:00〜12:00", { exact: true }),
  ).toBeVisible();
  const hourly = page.getByRole("table", { name: "パス別の 1 時間比較" });
  await expect(hourly.getByRole("rowheader").first()).toContainText("/b");
  await expect(hourly.getByRole("cell").first()).toHaveText("—前区間 —");
  await page.getByRole("button", { name: "週間", exact: true }).click();
  const week = page.getByRole("table", { name: "パス別の週間比較" });
  await expect(week.getByRole("rowheader").nth(1)).toContainText("/c");
  await expect(week).toContainText("前週 12");
  await page.goBack();
  await expect(hourly.getByRole("rowheader").first()).toContainText("/b");
});

test("時間比較の取得に失敗しても前回の期間と値を保つ", async ({ page }) => {
  await page.goto("/games");
  await expect(
    page.getByText("12/30 11:30〜12:00", { exact: true }),
  ).toBeVisible();
  await page.route("**/api/pages/games/trend", (route) => {
    const input = gameTrendRequest.parse(route.request().postDataJSON());
    const size = trendBins[input.interval] - 2;
    return route.fulfill({
      json: Array.from({ length: size }, (_, i) =>
        i === 3
          ? []
          : [
              ["/a", input.event === "level_end" ? 8 : i + 1, 1],
              ["/b", i === 0 ? 0 : 5, 0],
            ],
      ),
    });
  });
  await page.route("**/api/pages/games", (route) =>
    route.fulfill({ status: 502 }),
  );
  await page.getByRole("button", { name: "前へ" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "時間比較" }),
  ).toContainText("前回の取得結果");
  await expect(
    page.getByText("12/30 11:30〜12:00", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("table", { name: "パス別の 30 分比較" }),
  ).toContainText("前区間 12");
});

test("時間比較は本人の同一オリジンからの要求に限る", async ({ request }) => {
  const query = (Origin: string, token: string, minutes: string) =>
    request.post("/api/pages/games", {
      headers: { Origin, "Cf-Access-Jwt-Assertion": token },
      data: { minutes },
    });
  const local = "http://127.0.0.1:8791";
  expect((await query(local, "agent", "30")).status()).toBe(403);
  expect((await query("https://example.org", "owner", "30")).status()).toBe(
    403,
  );
  expect((await query(local, "owner", "10")).status()).toBe(400);
});

test("日別を日本時間の昨日で開き前日と比較して前後に移動できる", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/games?gamesEvent=level_start");
  await page.getByRole("button", { name: "/b を固定" }).click();
  await page.getByRole("button", { name: "日別", exact: true }).click();
  await expect(page).toHaveURL(/gamesInterval=day/);
  const table = page.getByRole("table", { name: "パス別の日別比較" });
  await expect(table.getByRole("rowheader").first()).toContainText("/b");
  await expect(table).toContainText("前日 12（-2）");
  await expect(
    page.locator(".interval-nav").getByText("2026-12-29", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("前日 2026-12-28")).toBeVisible();
  await expect(page.getByRole("button", { name: "次へ" })).toBeDisabled();
  await page.getByRole("button", { name: "前へ" }).click();
  await expect(page.getByText("前日 2026-12-27")).toBeVisible();
  await page.getByRole("button", { name: "最新へ" }).click();
  await expect(
    page.locator(".interval-nav").getByText("2026-12-29", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(table).toBeVisible();
  await expectNoOverflow(page);
});

async function expectNoOverflow(page: Page) {
  const documentWidth = await page.evaluate(() => {
    const root = document.documentElement;
    return {
      content: root.scrollWidth,
      available: root.getBoundingClientRect().width,
    };
  });
  expect(documentWidth.content).toBeLessThanOrEqual(documentWidth.available);
}

test("固定した順に同じ区間で推移を読みイベントと粒度を切り替える", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 780 });
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/games/trend"))
      requests.push(gameTrendRequest.parse(request.postDataJSON()).event);
  });
  await page.goto("/games?gamesEvent=level_start");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await expect(button("/a を固定")).toBeVisible();
  expect(requests).toHaveLength(0);
  await button("/b を固定").click();
  await button("/a を固定").click();
  await button("推移を見る").click();
  const region = page.getByRole("region", { name: "固定したゲームの推移" });
  const charts = region.getByRole("figure");
  const cursor = region.getByRole("slider");
  await expect(charts).toHaveCount(2);
  await expect(charts.first()).toContainText("/b");
  await expect(charts.first()).toContainText("0 回");
  await expect(charts.last()).toContainText("10 回");
  await expect(charts.last()).toContainText("前区間比 -2");
  await expect(region).toContainText("30 分ごと・12 時間");
  await expect(cursor).toHaveAttribute("max", "23");
  await cursor.press("ArrowLeft");
  await expect(charts.first().locator("b")).toHaveText("—");
  await expect(charts.last().locator("b")).toHaveText("12 回");
  await cursor.press("ArrowLeft");
  await expect(charts.first().locator("b")).toHaveText("5 回");
  await expect(charts.last().locator("b")).toHaveText("22 回");
  await button("人数").click();
  await expect(charts.last().locator("b")).toHaveText("1 人");
  await expect(charts.first().locator("b")).toHaveText("0 人");
  expect(requests).toEqual(["level_start"]);
  await button("回数").click();
  await page
    .getByRole("columnheader", { name: /終了/ })
    .getByRole("button")
    .click();
  await expect(region).toContainText("終了の回数の推移");
  await cursor.press("Home");
  await expect(charts.last().locator("b")).toHaveText("8 回");
  expect(requests).toEqual(["level_start", "level_end"]);
  for (const [name, span, max] of [
    ["1 時間", "1 時間ごと・24 時間", "23"],
    ["日別", "日別・14 日間", "13"],
    ["週間", "週別・8 週間", "7"],
  ] as const) {
    await button(name).click();
    await expect(region).toContainText(span);
    await expect(cursor).toHaveAttribute("max", max);
    await expect(charts.first()).toContainText("/b");
    await expectNoOverflow(page);
  }
  await button("/b の固定を解除").click();
  await button("/a の固定を解除").click();
  await expect(region).toHaveCount(0);
});

test("推移の取得失敗時は表を残してグラフだけ再取得する", async ({ page }) => {
  await page.route(
    "**/api/pages/games/trend",
    (route) => route.fulfill({ status: 502 }),
    { times: 1 },
  );
  await page.goto("/games");
  await page.getByRole("button", { name: "/a を固定" }).click();
  await expect(page.getByText("推移を取得できませんでした。")).toBeVisible();
  await expect(
    page.getByRole("table", { name: "パス別の 30 分比較" }),
  ).toContainText("前区間 12");
  await page.getByRole("button", { name: "推移を再取得" }).click();
  await expect(page.getByRole("img", { name: /開始の推移/ })).toBeVisible();
});

test("未確定値は初期表示で含めて切り替え後も時間幅と固定行を引き継ぐ", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  const mode = page.getByRole("switch", { name: "未確定値を含む" });
  const requests: boolean[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/pages/games"))
      requests.push(
        gameIntervalRequest.parse(request.postDataJSON()).provisional === true,
      );
  });
  await page.goto("/games?gamesInterval=60&gamesEvent=level_start");
  await expect(mode).toBeChecked();
  await page.getByRole("button", { name: "/a を固定", exact: true }).click();
  expect(requests).toEqual([true]);
  await mode.click();
  await expect(mode).not.toBeChecked();
  await expect(
    page.getByRole("table", { name: "パス別の 1 時間比較" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "/a の固定を解除" }),
  ).toBeVisible();
  expect(requests).toEqual([true, false]);
  await page.getByRole("button", { name: "30 分", exact: true }).click();
  await expect(mode).not.toBeChecked();
  await expect(
    page.getByRole("table", { name: "パス別の 30 分比較" }),
  ).toBeVisible();
  await mode.press("Space");
  await expect(mode).toBeChecked();
  await expect(
    page.getByRole("table", { name: "パス別の 30 分比較" }),
  ).toBeVisible();
  expect(requests).toEqual([true, false, false, true]);
  await page.goBack();
  await expect(mode).not.toBeChecked();
  await page.getByRole("button", { name: "日別", exact: true }).click();
  await expect(mode).toHaveCount(0);
  await page.getByRole("button", { name: "週間", exact: true }).click();
  await expect(mode).toHaveCount(0);
});

test("速報で表と固定グラフを同じ分数にそろえ前の時間帯から戻れる", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.route("**/api/pages/games", (route) => {
    const { provisional, end, current } = gameIntervalRequest.parse(
      route.request().postDataJSON(),
    );
    const latest = new Date(fetched.getTime() - 4 * 3600000);
    const period = {
      covered: current ? 11 : 60,
      omitted: false,
      pages: [{ path: "/a", views: 27, peak: 5 }],
    };
    return route.fulfill({
      json: provisional
        ? {
            latest,
            latestEnd: fetched,
            canOpenCurrent: true,
            end:
              end ??
              (current ? new Date(fetched.getTime() + 3600000) : fetched),
            observedMinutes: current ? 11 : undefined,
            rows: [],
            live: {
              recent: period,
              previous: { ...period, covered: current ? 11 : 36 },
            },
          }
        : { latest, end: latest, rows },
    });
  });
  await page.goto("/games?gamesInterval=60");
  const range = page.locator(".interval-nav strong");
  await expect(range).toHaveText("12/30 11:00〜12:00");
  await expect(page.locator(".interval-live")).toContainText("60 分中 36 分");
  const first = page.getByRole("cell").first();
  await expect(first).toContainText("1 分最多 5 人");
  await expect(first).not.toContainText("（0）");
  await expect(page.getByRole("cell").nth(1)).toHaveText("—前区間 —");
  await page.getByRole("button", { name: "次へ" }).click();
  await expect(range).toHaveText("12/30 12:00〜12:11");
  await expect(page.locator(".interval-nav small")).toHaveText(
    "前区間 12/30 11:00〜11:11",
  );
  await expect(page.getByRole("button", { name: "次へ" })).toBeDisabled();
  const request = page.waitForRequest("**/api/pages/games/trend");
  await page.getByRole("button", { name: "/a を固定", exact: true }).click();
  expect(
    gameTrendRequest.parse((await request).postDataJSON()).observedMinutes,
  ).toBe(11);
  const cursor = page.getByRole("slider", { name: "推移の表示区間" });
  await expect(cursor).toHaveAttribute("aria-valuetext", /12:00〜12:11$/);
  await cursor.press("ArrowLeft");
  await expect(cursor).toHaveAttribute("aria-valuetext", /11:00〜11:11$/);
  await expectNoOverflow(page);
  await page.getByRole("button", { name: "前へ" }).click();
  await expect(range).toHaveText("12/30 11:00〜12:00");
  await page.getByRole("button", { name: "次へ" }).click();
  await expect(range).toHaveText("12/30 12:00〜12:11");
  await page.getByRole("switch", { name: "未確定値を含む" }).click();
  await expect(range).toHaveText("12/30 07:00〜08:00");
  await expect(page.locator(".interval-latest")).not.toContainText("途中経過");
  await expect(page.getByRole("button", { name: "次へ" })).toBeDisabled();
});
