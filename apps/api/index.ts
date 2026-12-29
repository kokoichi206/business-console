import { createRemoteJWKSet, jwtVerify, errors } from "jose";
import { createApp } from "./app.ts";
let keys: ReturnType<typeof createRemoteJWKSet> | undefined;
import { syncSites } from "./siteEvents.ts";
import { sync } from "./analytics.ts";
import type { Bindings } from "./app.ts";
const app = createApp(async (env, role, token) => {
  const audience = role === "agent" ? env.AGENT_AUD : env.OWNER_AUD;
  if (!token || !env.TEAM || !audience) return false;
  const issuer = "https://" + env.TEAM;
  keys ??= createRemoteJWKSet(new URL(issuer + "/cdn-cgi/access/certs"));
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer,
      audience,
      algorithms: ["RS256"],
      requiredClaims: ["exp"],
    });
    return role === "owner"
      ? typeof payload.email === "string"
      : Boolean(env.CLIENT_ID) && payload.common_name === env.CLIENT_ID;
  } catch (error) {
    if (error instanceof errors.JOSEError) return false;
    throw error;
  }
});

export default {
  fetch: app.fetch,
  async scheduled(_event: unknown, env: Bindings) {
    if (!env.ANALYTICS) return;
    const runs = await Promise.allSettled([sync(env), syncSites(env)]);
    if (runs.some((r) => r.status === "rejected"))
      throw Error("Analytics sync failed");
  },
};
