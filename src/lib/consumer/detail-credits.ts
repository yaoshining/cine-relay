import { z } from "zod";
import { tmdbImagePath } from "./search-images";

// PostgreSQL JSONB rejects NUL and unpaired UTF-16 surrogates.
const safeText = (schema: z.ZodString) => schema.refine(value => !value.includes("\0") && !/[\uD800-\uDFFF]/u.test(value));
const person = z.object({
  id: z.int().positive(),
  name: safeText(z.string().min(1)),
  profilePath: tmdbImagePath,
});
export const castCredit = person.extend({ character: safeText(z.string()), order: z.int().nonnegative() });
export const crewCredit = person.extend({ job: safeText(z.string().min(1)), department: safeText(z.string().min(1)) });
export const maxCastCredits = 30;
export const maxCrewCredits = 20;
export const detailCredits = z.object({
  cast: z.array(castCredit).max(maxCastCredits).describe("按 order 升序排列。"),
  crew: z.array(crewCredit).max(maxCrewCredits).describe("导演、编剧、创作者、执行制片等核心主创。"),
});
export type DetailCredits = z.infer<typeof detailCredits>;

export function wantsDetailCredits(query: URLSearchParams) {
  const values = query.getAll("credits");
  return values.length === 1 && values[0] === "1";
}

export const creditsParameter = {
  name: "credits",
  in: "query",
  required: false,
  schema: { type: "string" },
  example: "1",
  description: "仅当 credits 恰好出现一次且值为 1 时返回 credits（无人员时返回空列表）。头像 profilePath 始终为 TMDB 相对路径或 null，不依赖搜索的 images 参数。",
};
