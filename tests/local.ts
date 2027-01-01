import { createApp } from "../apps/api/app.ts";
export default createApp(async (_env, role, token) =>
  Promise.resolve(role === token),
);
