import { wantsSearchImages } from "./search-images";

export const wantsDetailImages = wantsSearchImages;

export const movieDetailImagesParameter = {
  name: "images",
  in: "query",
  required: false,
  schema: { type: "string" },
  example: "1",
  description: "仅当 images 恰好出现一次且值为 1 时返回 backdropPath（TMDB 相对路径或 null）；省略、重复或其他值均不返回该字段。posterPath 的返回规则不变。",
};
