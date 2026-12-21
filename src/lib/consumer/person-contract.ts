import { z } from "zod";
import { tmdbImagePath } from "./search-images";
import { locale } from "./tv-contract";

export const personIdPath = z.string().regex(/^[1-9][0-9]{0,15}$/)
  .refine(value => Number.isSafeInteger(Number(value)) && String(Number(value)) === value);

export const personDetailSchema = z.object({
  personId: z.int().positive(),
  locale,
  name: z.string().min(1),
  biography: z.string().nullable().describe("TMDB 人物简介；缺失或仅为空白时为 null。不额外查询其他语言。"),
  profilePath: tmdbImagePath,
});

export const personDetailResponse = personDetailSchema.extend({
  cache: z.enum(["hit", "refreshed", "stale"]),
});
