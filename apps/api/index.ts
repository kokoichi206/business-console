import { archiveSocial } from "./socialArchive.ts";
import { syncSocial } from "./socialSync.ts";
import { scheduleBI } from "./bi.ts";
import { syncAudience } from "./audience.ts";
import { syncPages } from "./pages.ts";
import { syncGoogle } from "./google.ts";
import { publishPopularity } from "./popularity.ts";
import { saveGameMinutes } from "./gameMinutes.ts";
import { sample } from "./monitor.ts";
import { createRemoteJWKSet, jwtVerify, errors } from "jose";
import { createApp } from "./app.ts";
let keys: ReturnType<typeof createRemoteJWKSet> | undefined;
import { syncSites } from "./siteEvents.ts";
import { sync } from "./analytics.ts";
import type { Bindings } from "./app.ts";
const app = createApp(async (env, role, token) => {
  const audience =
    role === "publisher"
      ? env.PUBLISHER_AUD
      : role === "agent"
        ? env.AGENT_AUD
        : env.OWNER_AUD;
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
    if (role === "publisher")
      return (
        Boolean(env.PUBLISHER_ID) && payload.common_name === env.PUBLISHER_ID
      );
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
  async scheduled(event: { cron: string }, env: Bindings) {
    if (event.cron === "37 */6 * * *") return syncGoogle(env);
    if (event.cron === "6,21,36,51 * * * *") {
      const tasks = await Promise.allSettled([
        scheduleBI(env),
        archiveSocial(env),
        env.ANALYTICS ? sample(env, "bite") : undefined,
      ]);
      for (const task of tasks)
        if (task.status === "rejected") throw task.reason;
      return;
    }
    if (!env.ANALYTICS) {
      if (event.cron === "3,8,13,18,23,28,33,38,43,48,53,58 * * * *")
        await syncSocial(env);
      return;
    }
    switch (event.cron) {
      case "3,8,13,18,23,28,33,38,43,48,53,58 * * * *": {
        const results = await Promise.allSettled([
          sample(env, "live").then(async (live) => {
            if (live) await publishPopularity(env, live);
          }),
          saveGameMinutes(env),
          syncSocial(env),
        ]);
        if (results.some((result) => result.status === "rejected"))
          throw Error("Five-minute sync failed");
        return;
      }
      case "55 * * * *": {
        const [shop, audience] = await Promise.allSettled([
          sample(env, "booth"),
          syncAudience(env),
        ]);
        const failures = [];
        if (shop.status === "rejected") failures.push("shop");
        if (audience.status === "rejected") failures.push("audience");
        if (failures.length)
          throw Error("Hourly sync failed: " + failures.join(", "));
        return;
      }
      case "17 * * * *":
        break;
      default:
        throw Error("Unknown schedule");
    }
    const runs = await Promise.allSettled([
      sync(env),
      syncSites(env),
      syncPages(env),
    ]);
    if (runs.some((r) => r.status === "rejected"))
      throw Error("Analytics sync failed");
  },
};
