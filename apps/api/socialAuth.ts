import { EncryptJWT, jwtDecrypt, base64url } from "jose";
import { key } from "@business-console/contracts/social";
import type { Bindings } from "./app.ts";
import type { SocialAccount } from "@business-console/db";
export function secret(env: Bindings) {
  if (!env.SOCIAL_KEY) throw Error("Missing social key");
  return base64url.decode(env.SOCIAL_KEY);
}
export function protect(
  env: Bindings,
  account: string,
  provider: "buffer" | "x",
  value: unknown,
) {
  return new EncryptJWT({ value })
    .setSubject(account)
    .setAudience(provider)
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .encrypt(secret(env));
}
export async function unlock(
  env: Bindings,
  subject: string,
  audience: string,
  credential: string,
) {
  const { payload } = await jwtDecrypt(credential, secret(env), {
    subject,
    audience,
    keyManagementAlgorithms: ["dir"],
    contentEncryptionAlgorithms: ["A256GCM"],
  });
  return payload.value;
}
export async function bufferKey(env: Bindings, a: SocialAccount) {
  return key.parse(await unlock(env, a.account, "buffer", a.credential));
}
