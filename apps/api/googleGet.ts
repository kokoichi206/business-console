export async function get(url: URL, token: string) {
  const res = await fetch(url, {
    headers: { Authorization: "Bearer " + token },
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw Error("Google HTTP " + res.status);
  const json: unknown = await res.json();
  return json;
}
