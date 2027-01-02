import { test, expect } from "@playwright/test";
test("投稿専用の認証は既存の本人・閲覧専用と相互利用できない", async ({
  request,
}) => {
  for (const role of ["publisher", "agent", "owner"]) {
    const headers = { "Cf-Access-Jwt-Assertion": role };
    for (const [url, allowed] of [
      ["/api/social/accounts", "owner"],
      ["/publisher/accounts", "publisher"],
      ["/agent/targets", "agent"],
    ] as const) {
      expect((await request.get(url, { headers })).status()).toBe(
        role === allowed ? 200 : 403,
      );
    }
    expect(
      (
        await request.post("/api/social/schedule", {
          headers: { ...headers, Origin: "https://example.org" },
          data: {},
        })
      ).status(),
    ).toBe(403);
  }
  expect(
    (
      await request.post("/publisher/bind", {
        headers: { "Cf-Access-Jwt-Assertion": "publisher" },
        data: {},
      })
    ).status(),
  ).toBe(404);
});
test("連携先を選んで投稿の実測と欠測を確認する", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const account = "sample";
  const published = Date.parse("2026-12-01T00:00:00Z");
  const latest = {
    at: published + 3600000,
    metrics: { impression_count: 80, url_link_clicks: 0 },
    error: null,
  };
  const post = {
    account,
    external_key: "demo",
    scheduled: null,
    published,
    status: "published",
    text: "見本",
    metadata: {},
    post_id: "123",
    latest,
    url: null,
    next: null,
  };
  await page.route("**/api/social/accounts", (route) =>
    route.fulfill({
      json: [
        {
          account,
          name: "example",
          expires: "2027-12-01",
          publish: false,
          collect: false,
          connected: true,
        },
      ],
    }),
  );
  await page.route("**/api/social/posts?*", (route) =>
    route.fulfill({ json: [post] }),
  );
  await page.route("**/api/social/detail?*", (route) =>
    route.fulfill({
      json: {
        post,
        samples: [
          latest,
          { at: published + 3700000, error: "X HTTP 429", metrics: null },
        ],
      },
    }),
  );
  await page.goto("/connections");
  await expect(
    page.getByText("投稿用 MCP に閲覧と予約・取消を許可"),
  ).toBeVisible();
  await page.getByRole("link", { name: "SNS・記事" }).click();
  await page.getByRole("button", { name: "実績の履歴" }).click();
  await expect(page.getByText("0.00%")).toBeVisible();
  await page.getByRole("button", { name: "全観測を表示" }).click();
  await expect(page.getByText("X HTTP 429")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test("本人がチャンネルを選び日本時間で予約して取り消す", async ({ page }) => {
  const account = "sample";
  const channel = {
    organization: "org",
    channel: "demo",
    user: "12345",
    name: "example",
  };
  const expires = "2099-01-01";
  let saved = false;
  const scheduled = Date.parse("2031-05-02T10:30:00Z");
  const post = {
    account,
    external_key: "test",
    published: null,
    scheduled,
    status: "scheduled",
    text: "見本",
    metadata: {},
    post_id: null,
    latest: null,
    url: null,
    next: scheduled,
  };
  let state = "empty";
  await page.route("**/api/social/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path.endsWith("/accounts"))
      return route.fulfill({
        json: saved
          ? [
              {
                account,
                name: "example",
                expires,
                publish: false,
                collect: false,
                connected: false,
              },
            ]
          : [],
      });
    if (path.endsWith("/usage")) return route.fulfill({ json: { used: 0 } });
    if (path.endsWith("/channels")) return route.fulfill({ json: [channel] });
    if (path.endsWith("/bind")) {
      expect(req.postDataJSON()).toEqual({
        ...channel,
        token: "test-secret",
        account,
        expires,
      });
      saved = true;
      return route.fulfill({ json: { account } });
    }
    if (path.endsWith("/posts"))
      return route.fulfill({
        json: state === "empty" ? [] : [{ ...post, status: state }],
      });
    if (path.endsWith("/schedule")) {
      expect(req.postDataJSON()).toEqual({
        account,
        external_key: "test",
        text: "見本 {{link}}",
        landing_url: "https://example.org/",
        scheduled_at: new Date(scheduled).toISOString(),
      });
      state = "scheduled";
      return route.fulfill({ json: post });
    }
    expect(path).toBe("/api/social/cancel");
    expect(req.postDataJSON()).toEqual({ account, external_key: "test" });
    state = "canceled";
    return route.fulfill({ json: { status: state } });
  });
  await page.goto("/connections");
  await page.getByLabel("Buffer API キー").fill("test-secret");
  await page.getByRole("button", { name: "チャンネルを確認" }).click();
  await page.getByLabel("共通名").fill(account);
  await page.getByLabel("キーの有効期限").fill(expires);
  await page.getByRole("button", { name: "連携を保存" }).click();
  await expect(page.getByText("sample · example")).toBeVisible();
  await page.getByRole("link", { name: "SNS・記事" }).click();
  await page.getByText("新しい予約").click();
  await page.getByLabel("管理キー").fill("test");
  await page.getByLabel("公開日時（日本時間）").fill("2031-05-02T19:30");
  await page.getByRole("textbox", { name: "本文" }).fill("見本 {{link}}");
  await page.getByLabel("リンク先").fill("https://example.org/");
  await page.getByRole("button", { name: "example に予約する" }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "予約を取り消す" }).click();
  await expect(page.getByText("取消済み")).toBeVisible();
});

test("X の読み取り認証は本人だけが開始できて支払いが必要な場合は案内を表示する", async ({
  page,
  request,
}) => {
  const account = "sample";
  const auth = { clientId: "test-app", clientSecret: "test-secret" };
  const data = { account, auth };
  for (const role of ["agent", "publisher", "owner"]) {
    const headers = {
      "Cf-Access-Jwt-Assertion": role,
      Origin:
        role === "owner" ? "https://example.org" : "http://127.0.0.1:8791",
    };
    expect(
      (await request.post("/api/social/x", { headers, data })).status(),
    ).toBe(403);
  }
  await page.route("**/api/social/accounts", (route) =>
    route.fulfill({
      json: [
        {
          account,
          name: "example",
          expires: "2099-12-31",
          publish: false,
          connected: false,
          collect: false,
        },
      ],
    }),
  );
  await page.route("**/api/social/x", async (route) => {
    expect(route.request().postDataJSON()).toEqual(data);
    await route.fulfill({
      json: { url: "https://x.com/i/oauth2/authorize?client_id=test-app" },
    });
  });
  await page.route(
    "https://x.com/i/oauth2/authorize?client_id=test-app",
    (route) => route.fulfill({ body: "認証テスト" }),
  );
  await page.goto("/connections?x=credits");
  await expect(
    page.getByText("本人確認に必要な X API クレジットが不足しています。"),
  ).toBeVisible();
  await page.getByText("X の読み取り用認証を設定").click();
  await page.getByLabel("Client ID").fill(auth.clientId);
  await page.getByLabel("Client Secret").fill(auth.clientSecret);
  await page
    .getByRole("button", { name: "X で認証して本人確認（従量課金）" })
    .click();
  await expect(page).toHaveURL(
    "https://x.com/i/oauth2/authorize?client_id=test-app",
  );
});
