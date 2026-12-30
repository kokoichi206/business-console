import type { D1Database } from "@cloudflare/workers-types";
import { and, eq, lt, isNull, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type {
  AccountKey,
  Account,
  Report,
} from "@business-console/contracts/google";
import { googleAccounts as accounts } from "./schema.ts";

const match = ({ service, id }: AccountKey) =>
  and(eq(accounts.service, service), eq(accounts.id, id));
export function connectGoogle(
  db: D1Database,
  account: Account,
  credential: string,
) {
  const { name, zone } = account;
  return drizzle(db)
    .insert(accounts)
    .values({ ...account, credential })
    .onConflictDoUpdate({
      target: [accounts.service, accounts.id],
      set: {
        name,
        zone,
        credential,
        attempted: null,
        fetched: null,
        report: null,
      },
    });
}
export function disconnectGoogle(db: D1Database, key: AccountKey) {
  return drizzle(db).delete(accounts).where(match(key));
}
export function googleReports(db: D1Database) {
  const { service, id, name, zone, attempted, fetched, report } = accounts;
  return drizzle(db)
    .select({ service, id, name, zone, attempted, fetched, report })
    .from(accounts)
    .orderBy(service, name, id);
}
export function googleSources(db: D1Database, key?: AccountKey) {
  const { service, id, zone, credential } = accounts;
  return drizzle(db)
    .select({ service, id, zone, credential })
    .from(accounts)
    .where(key && match(key));
}
export function videoSource(db: D1Database, id: string) {
  const { credential, report } = accounts;
  return drizzle(db)
    .select({ credential, report })
    .from(accounts)
    .where(match({ id, service: "youtube" }))
    .get();
}
export type GoogleSource = Awaited<ReturnType<typeof googleSources>>[number];
export function recordGoogleSync(
  db: D1Database,
  source: GoogleSource,
  attempted: number,
  report: Report | null,
) {
  // 再接続前の取得結果で新しい接続の実績を上書きしない。
  return drizzle(db)
    .update(accounts)
    .set(report ? { attempted, fetched: attempted, report } : { attempted })
    .where(
      and(
        match(source),
        eq(accounts.credential, source.credential),
        or(isNull(accounts.attempted), lt(accounts.attempted, attempted)),
      ),
    );
}
