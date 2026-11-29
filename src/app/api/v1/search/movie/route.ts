import { movieSearch } from "@/lib/consumer/movie-search";
import { getDb } from "@/lib/db/client";
import { managedTmdbTransport } from "@/lib/tmdb/managed-client";

export async function GET(request: Request) {
  return movieSearch(request, getDb, managedTmdbTransport);
}
