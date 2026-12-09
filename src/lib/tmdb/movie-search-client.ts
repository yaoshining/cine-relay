import { z } from "zod";
import { tmdbImagePath } from "../consumer/search-images";
import type { movieSearchInput } from "../consumer/movie-search-contract";
import { TmdbRequestError, type createTmdbTransport } from "./movie-client";
import { tmdbIdSchema, tmdbReleaseDateSchema } from "./movie-selection";

const listing = z.object({
  page: z.int().positive(),
  total_pages: z.int().nonnegative(),
  total_results: z.int().nonnegative(),
  results: z.array(z.object({
    id: tmdbIdSchema,
    title: z.string(),
    original_title: z.string(),
    release_date: tmdbReleaseDateSchema.or(z.literal("")).nullish(),
    overview: z.string().nullish(),
    adult: z.boolean().nullish(),
    poster_path: z.unknown().optional().transform(value => tmdbImagePath.safeParse(value).data ?? null),
  })).max(100),
});

export async function searchTmdbMovies(request: ReturnType<typeof createTmdbTransport>, input: z.infer<typeof movieSearchInput>) {
  const params = new URLSearchParams({
    query: input.query,
    language: input.lang,
    page: String(input.page),
    include_adult: "false",
  });
  if (input.primary_release_year !== undefined) {
    params.set("primary_release_year", String(input.primary_release_year));
  }
  const response = listing.safeParse(await request("/search/movie", params));
  if (!response.success || response.data.page !== input.page) {
    throw new TmdbRequestError("invalid_response");
  }
  const data = response.data;
  return {
    locale: input.lang,
    page: data.page,
    totalPages: data.total_pages,
    totalResults: data.total_results,
    results: data.results.filter((movie) => movie.adult !== true).map((movie) => ({
      tmdbId: String(movie.id),
      title: movie.title,
      originalTitle: movie.original_title,
      releaseDate: movie.release_date || null,
      overview: movie.overview || null,
      posterPath: movie.poster_path,
    })),
  };
}
