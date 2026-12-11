import { z } from "zod";
import { locale } from "./tv-contract";
import { tmdbImagePath } from "./search-images";

export const movieSearchInput = z.strictObject({
  query: z.string().min(1).max(120).refine((query) => !query.includes("\0")),
  primary_release_year: z.int().min(1000).max(9999).optional(),
  lang: locale.default("zh-CN"),
  page: z.int().min(1).max(500).default(1),
});

export const movieSearchCandidate = z.object({
  tmdbId: z.string().regex(/^[1-9][0-9]{0,18}$/),
  title: z.string(),
  originalTitle: z.string(),
  releaseDate: z.iso.date().nullable(),
  overview: z.string().nullable(),
});

export const movieSearchResult = z.object({
  locale,
  page: z.int().min(1).max(500),
  totalPages: z.int().nonnegative(),
  totalResults: z.int().nonnegative(),
  cache: z.enum(["hit", "refreshed"]),
  results: z.array(movieSearchCandidate).max(100),
});
export const movieSearchResultWithImages = movieSearchResult.extend({
  results: z.array(movieSearchCandidate.extend({ posterPath: tmdbImagePath })).max(100),
});
