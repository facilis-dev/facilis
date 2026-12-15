import { z } from "@facilis.dev/core/zod";
import { defineAuthorizedHandler, fail } from "@facilis.dev/core";

export default defineAuthorizedHandler(
  {
    permission: ["jobs:read"],
    params: z.object({ id: z.uuid() }),
    dbTables: [],
    description: "Read one background job by id (queue state is server-side).",
  },
  async (_event, { params, jobs }) => {
    const job = await jobs.get(params.id);
    if (job === null) return fail("not_found");
    return job;
  },
);
