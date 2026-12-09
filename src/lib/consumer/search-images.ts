import { z } from "zod";

export const tmdbImagePath = z.string().regex(/^\/[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/).nullable()
  .describe("TMDB 相对图片路径（如 /abc.jpg），不含域名；上游缺失、为空或路径无效时为 null。");

export function wantsSearchImages(query: URLSearchParams) {
  const values = query.getAll("images");
  return values.length === 1 && values[0] === "1";
}

export function searchResourceKey(parts: readonly unknown[], images: boolean) {
  return JSON.stringify(images ? [...parts, "poster-v1"] : parts);
}

export const searchImagesParameter = {
  name: "images",
  in: "query",
  required: false,
  schema: { type: "string" },
  example: "1",
  description: "仅当 images 恰好出现一次且值为 1 时，每条候选包含 posterPath（相对路径或 null）；省略、重复或其他值均不返回该字段。",
};
