import { personApi } from "@/lib/consumer/person-api";
import { getDb } from "@/lib/db/client";
import { managedTmdbTransport } from "@/lib/tmdb/managed-client";
import { personClient } from "@/lib/tmdb/person-client";

export async function GET(request: Request, { params }: { params: Promise<{ personId: string }> }) {
  return personApi(request, (await params).personId, getDb, personClient(managedTmdbTransport()));
}
