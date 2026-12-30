import { cookies } from "next/headers";
import { cache } from "react";
import { PEOPLE, person } from "./people";
import { ensureWorkspace } from "./store";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const session = cache(async () => {
  const jar = await cookies();
  const workspaceId = jar.get("tf_ws")?.value ?? "";
  if (!UUID.test(workspaceId)) throw new Error("No workspace cookie.");
  await ensureWorkspace(workspaceId);
  return { workspaceId, me: person(jar.get("tf_user")?.value) ?? PEOPLE[0] };
});
