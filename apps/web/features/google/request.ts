export async function request(path: string, body?: object) {
  const response = await fetch("/api/google" + path, {
    redirect: "error",
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  if (!response.ok) throw Error();
  if (response.status === 204) return;
  const value: unknown = await response.json();
  return value;
}
