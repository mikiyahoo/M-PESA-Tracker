import { z } from "zod";

export const DeptBody = z.object({
  name: z.string().trim().min(2).max(120),
  sections: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
});
