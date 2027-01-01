import reports from "./reports.json" with { type: "json" };
const minute = 60000;
const hour = 60 * minute;
export const names = Object.keys(reports);
const origin = "https://bigquery.googleapis.com";
export const iso = (t) => new Date(t).toISOString().replace(".000Z", "Z");
export function windows(t, daily) {
  const end = daily
    ? Math.floor((t + 9 * hour) / 86400000) * 86400000 - 9 * hour
    : Math.floor(t / (15 * minute)) * 15 * minute;
  return Array.from({ length: daily ? 72 : 1 }, (_, i) => [
    end - (i + 1) * hour,
    end - i * hour,
  ]);
}
async function call(url, headers, body) {
  const response = await fetch(url, {
    headers,
    method: body ? "POST" : "GET",
    body,
    signal: AbortSignal.timeout(100000),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw Error(
      new URL(url).pathname.split("/").at(-1) +
        " HTTP " +
        response.status +
        " " +
        (error?.error?.status || error?.error?.errors?.[0]?.reason || ""),
    );
  }
  return response.json();
}
const encode = (v) =>
  btoa(typeof v === "string" ? v : String.fromCharCode(...v))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
export async function connect(cfg) {
  const url = "https://oauth2.googleapis.com/token";
  const iat = Math.floor(Date.now() / 1000);
  const header = encode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = encode(
    JSON.stringify({
      iss: cfg.email,
      aud: url,
      scope: "https://www.googleapis.com/auth/bigquery",
      iat,
      exp: iat + 3600,
    }),
  );
  const payload = header + "." + claims;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    Uint8Array.from(atob(cfg.key.replace(/-----[^-]+-----|\s/g, "")), (c) =>
      c.charCodeAt(0),
    ),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign(
      "RSASSA-PKCS1-v1_5",
      key,
      new TextEncoder().encode(payload),
    ),
  );
  const auth = await call(
    url,
    {},
    new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: payload + "." + encode(sig),
    }),
  );
  const base = "/bigquery/v2/projects/" + cfg.project;
  return (path, body, upload = false) =>
    call(
      origin + (upload ? "/upload" : "") + base + path,
      {
        authorization: "Bearer " + auth.access_token,
        "content-type": upload
          ? "multipart/related; boundary=traffic_sync"
          : "application/json",
      },
      upload ? body : JSON.stringify(body),
    );
}
async function read(cfg, name, a, b) {
  const { dimensions, metrics, html } = reports[name];
  const filter = {
    clientRequestHTTPHost: cfg.host,
    datetime_geq: iso(a),
    datetime_lt: iso(b),
  };
  if (html)
    Object.assign(filter, {
      requestSource: "eyeball",
      clientRequestHTTPMethodName: "GET",
      edgeResponseStatus: 200,
      edgeResponseContentTypeName: "html",
    });
  const query =
    "query Sync($zone: string, $filter: filter) {viewer{zones(filter:{zoneTag:$zone}){httpRequestsAdaptiveGroups(limit:10000,filter:$filter){dimensions{" +
    dimensions +
    "} " +
    metrics +
    "}}}}";
  const result = await call(
    "https://api.cloudflare.com/client/v4/graphql",
    {
      authorization: "Bearer " + cfg.token,
      "content-type": "application/json",
    },
    JSON.stringify({ query, variables: { zone: cfg.zone, filter } }),
  );
  if (result.errors?.length)
    throw Error(
      "Cloudflare GraphQL " +
        result.errors[0].message
          .replace(/[a-f0-9]{32}/g, "[zone]")
          .slice(0, 180),
    );
  const rows = result.data.viewer.zones[0].httpRequestsAdaptiveGroups;
  if (!Array.isArray(rows)) throw Error("Missing report");
  return rows;
}
export async function slices(a, b, get, write) {
  const rows = await get(a, b);
  if (rows.length < 10000) {
    if (rows.length) await write(rows);
    return rows.length;
  }
  if (b - a <= minute) throw Error("Minute at Cloudflare row limit");
  const mid = a + Math.floor((b - a) / (2 * minute)) * minute;
  return (
    (await slices(a, mid, get, write)) + (await slices(mid, b, get, write))
  );
}
function line(row) {
  const out = { ...row.dimensions, requests: row.count };
  for (const group of ["sum", "avg", "ratio", "quantiles"])
    for (const [k, v] of Object.entries(row[group] ?? {}))
      out[group + "_" + k] = v;
  return JSON.stringify(out);
}
async function load(api, table, rows) {
  const metadata = {
    configuration: {
      load: {
        destinationTable: table,
        sourceFormat: "NEWLINE_DELIMITED_JSON",
        writeDisposition: "WRITE_APPEND",
        createDisposition: "CREATE_NEVER",
      },
    },
  };
  const body = new Blob([
    "--traffic_sync\r\nContent-Type: application/json\r\n\r\n",
    JSON.stringify(metadata),
    "\r\n--traffic_sync\r\nContent-Type: application/octet-stream\r\n\r\n",
    rows.map(line).join("\n"),
    "\r\n--traffic_sync--\r\n",
  ]);
  let job = await api("/jobs?uploadType=multipart", body, true);
  const { jobId, location } = job.jobReference;
  while (job.status.state !== "DONE") {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    job = await api("/jobs/" + jobId + "?location=" + location);
  }
  if (job.status.errorResult)
    throw Error("Load " + job.status.errorResult.reason + " " + jobId);
  if (Number(job.statistics.load.outputRows) !== rows.length)
    throw Error("Incomplete load");
}
export async function stage(cfg, name, a, b) {
  const api = await connect(cfg);
  const path = "/datasets/" + cfg.dataset + "/tables/";
  const { schema } = await api(path + name);
  // 再試行前の部分的な読み込みを再利用しない。失敗した表も期限で回収する。
  const tableId = "sync_" + crypto.randomUUID().replaceAll("-", "");
  const tableReference = {
    projectId: cfg.project,
    datasetId: cfg.dataset,
    tableId,
  };
  await api(path.slice(0, -1), {
    tableReference,
    schema,
    expirationTime: String(Date.now() + 6 * hour),
  });
  const count = await slices(
    a,
    b,
    (x, y) => read(cfg, name, x, y),
    (rows) => load(api, tableReference, rows),
  );
  return { name, tableId, count };
}
export function sql(cfg, stages, a, b) {
  const table = (n) => "`" + cfg.project + "." + cfg.dataset + "." + n + "`";
  const range =
    "datetimeMinute >= TIMESTAMP '" +
    iso(a) +
    "' AND datetimeMinute < TIMESTAMP '" +
    iso(b) +
    "'";
  return [
    "BEGIN TRANSACTION;",
    ...stages.map(
      ({ name, tableId, count }) =>
        "DELETE FROM " +
        table(name) +
        " WHERE " +
        range +
        "; INSERT INTO " +
        table(name) +
        " SELECT * FROM " +
        table(tableId) +
        " WHERE " +
        range +
        "; ASSERT @@row_count = " +
        count +
        ";",
    ),
    "COMMIT TRANSACTION;",
  ].join("\n");
}
async function execute(cfg, query) {
  const api = await connect(cfg);
  let result = await api("/queries", {
    query,
    useLegacySql: false,
    location: "asia-northeast1",
    timeoutMs: 60000,
  });
  while (!result.jobComplete)
    result = await api(
      "/queries/" +
        result.jobReference.jobId +
        "?location=asia-northeast1&timeoutMs=30000",
    );
  return completedJob(api, result);
}
export async function completedJob(api, result) {
  const id = result.jobReference.jobId;
  // errors には警告も入るので、成否はジョブの最終状態で区別する。
  if (result.errors?.length) {
    const job = await api("/jobs/" + id + "?location=asia-northeast1");
    if (job.status.errorResult)
      throw Error("Query " + job.status.errorResult.reason + " " + id);
  }
  return id;
}

export function commit(cfg, stages, a, b) {
  return execute(cfg, sql(cfg, stages, a, b));
}
export function release(cfg, stages) {
  return execute(
    cfg,
    stages
      .map(
        ({ tableId }) =>
          "DROP TABLE IF EXISTS `" +
          cfg.project +
          "." +
          cfg.dataset +
          "." +
          tableId +
          "`;",
      )
      .join("\n"),
  );
}
