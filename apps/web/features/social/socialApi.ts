import {
  accountInfo,
  publication,
  report,
} from "@business-console/contracts/social";
export async function request(path: string, body?: object) {
  const response = await fetch("/api/social/" + path, {
    redirect: "error",
    ...(body instanceof FormData
      ? { method: "POST", body }
      : body
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : {}),
  });
  if (!response.ok) throw Error(String(response.status));
  const raw: unknown = await response.json();
  return raw;
}

export async function socialAccounts() {
  return accountInfo.array().parse(await request("accounts"));
}
export async function socialPosts(account: string, offset: number) {
  return publication
    .array()
    .parse(
      await request(
        "posts?" +
          new URLSearchParams({ account, offset: String(offset) }).toString(),
      ),
    );
}
export async function socialReport(account: string, external_key: string) {
  return report.parse(
    await request(
      "detail?" + new URLSearchParams({ account, external_key }).toString(),
    ),
  );
}
