import { z } from "zod";

export const brandProfileInputSchema = z.object({
  name: z.string().min(1).max(80),
  audience: z.string().min(1).max(500),
  positioning: z.string().min(1).max(1000),
  tone: z.string().min(1).max(500),
  columns: z.array(z.string().min(1).max(50)).min(1).max(20),
  keywords: z.array(z.string().min(1).max(50)).max(50),
  forbiddenPhrases: z.array(z.string().min(1).max(50)).max(100),
  defaultAuthor: z.string().max(64),
  defaultTheme: z.string().min(1),
  defaultColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});

export type BrandProfileInput = z.infer<typeof brandProfileInputSchema>;
