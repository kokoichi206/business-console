import { WorkflowEntrypoint } from "cloudflare:workers";
import { windows, stage, commit, release, iso, names } from "./sync.js";
const retry = {
  retries: { limit: 3, delay: "20 seconds", backoff: "exponential" },
  timeout: "12 minutes",
};
export class TrafficSync extends WorkflowEntrypoint {
  async run(event, step) {
    const cfg = JSON.parse(this.env.SYNC_CONFIG);
    const { time, daily } = event.payload;
    const results = [];
    for (const [a, b] of windows(time, daily)) {
      const stages = [];
      for (const name of names)
        stages.push(
          await step.do(iso(a) + " " + name, retry, () =>
            stage(cfg, name, a, b),
          ),
        );
      const id = await step.do(iso(a) + " publish", retry, () =>
        commit(cfg, stages, a, b),
      );
      await step.do(iso(a) + " release", retry, () => release(cfg, stages));
      results.push({
        start: iso(a),
        job: id,
        rows: stages.map((x) => x.count),
      });
    }
    return results;
  }
}
export default {
  async scheduled(event, env) {
    const daily = event.cron === "9 17 * * *";
    const time = event.scheduledTime;
    await env.SYNC.create({
      id: (daily ? "daily-" : "recent-") + time,
      params: { time, daily },
    });
  },
};
