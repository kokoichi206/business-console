import { z } from "zod";
import { channel } from "@business-console/contracts/social";
import type { SocialAccount } from "@business-console/db";

async function buffer(
  token: string,
  query: string,
  variables: Record<string, unknown> = {},
) {
  const response = await fetch("https://api.buffer.com", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query, variables }),
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error("Buffer");
  const raw: unknown = await response.json();
  return z
    .object({
      data: z.record(z.string(), z.unknown()),
      errors: z.never().optional(),
    })
    .parse(raw).data;
}
export async function channels(token: string, org?: string) {
  const organizations = org
    ? [{ id: org }]
    : z
        .object({ organizations: z.array(z.object({ id: z.string() })) })
        .parse(
          (await buffer(token, "query {account {organizations {id}}}")).account,
        ).organizations;
  const result = [];
  for (const { id: organization } of organizations) {
    const data = await buffer(
      token,
      "query($org:OrganizationId!){channels(input:{organizationId:$org}){id name service serviceId isDisconnected isLocked}}",
      { org: organization },
    );
    const list = z
      .array(
        z.object({
          id: z.string(),
          name: z.string(),
          service: z.string(),
          serviceId: z.string().nullable(),
          isDisconnected: z.boolean(),
          isLocked: z.boolean(),
        }),
      )
      .parse(data.channels);
    for (const c of list)
      if (c.service === "twitter" && !c.isDisconnected && !c.isLocked)
        result.push(
          channel.parse({
            organization,
            channel: c.id,
            name: c.name,
            user: c.serviceId,
          }),
        );
  }
  return result;
}
export async function verifyChannel(
  token: string,
  account: z.infer<typeof channel>,
) {
  return (await channels(token, account.organization)).some(
    (c) => c.channel === account.channel && c.user === account.user,
  );
}
export async function uploadVideo(
  token: string,
  organization: string,
  file: File,
) {
  const response = await fetch("https://uploads.buffer.com/uploads", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Tus-Resumable": "1.0.0",
      "Content-Type": "application/offset+octet-stream",
      "Upload-Length": String(file.size),
      "Upload-Metadata":
        "filename " +
        btoa("video.mp4") +
        ",organizationId " +
        btoa(organization),
    },
    body: file,
    redirect: "manual",
    signal: AbortSignal.timeout(90000),
  });
  if (response.status !== 201) throw Error("Upload");
  const raw: unknown = await response.json();
  return z
    .object({
      id: z.string().min(1),
      type: z.literal("video"),
      status: z.literal("ready"),
    })
    .parse(raw).id;
}
export async function createReservation(
  token: string,
  account: SocialAccount,
  text: string,
  dueAt: string,
  video: string | undefined,
) {
  const data = await buffer(
    token,
    "mutation($in:CreatePostInput!){createPost(input:$in){__typename ... on PostActionSuccess{post{id}} ... on MutationError{message}}}",
    {
      in: {
        text,
        channelId: account.channel,
        mode: "customScheduled",
        schedulingType: "automatic",
        dueAt,
        assets: video ? [{ video: { id: video } }] : [],
      },
    },
  );
  const result = z
    .union([
      z.object({ post: z.object({ id: z.string().min(1) }) }),
      z.object({ message: z.string() }),
    ])
    .parse(data.createPost);
  return "post" in result ? result.post.id : null;
}
export async function reservation(
  token: string,
  account: SocialAccount,
  id: string,
) {
  const data = await buffer(
    token,
    "query($id:PostId!){post(input:{id:$id}){id channelId status dueAt sentAt externalLink}}",
    { id },
  );
  return z
    .object({
      id: z.literal(id),
      channelId: z.literal(account.channel),
      status: z.string(),
      dueAt: z.iso.datetime({ offset: true }).nullable(),
      sentAt: z.iso.datetime({ offset: true }).nullable(),
      externalLink: z.string().nullable(),
    })
    .parse(data.post);
}
export async function cancelReservation(token: string, id: string) {
  const data = await buffer(
    token,
    "mutation($id:PostId!){deletePost(input:{id:$id}){... on DeletePostSuccess{id} ... on MutationError{message}}}",
    { id },
  );
  return z.object({ id: z.literal(id) }).safeParse(data.deletePost).success;
}
