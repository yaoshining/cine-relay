import { z } from "zod";
import { castCredit, crewCredit, maxCastCredits, maxCrewCredits, type DetailCredits } from "../consumer/detail-credits";
import { tmdbImagePath } from "../consumer/search-images";

const coreJobs = new Set([
  "Director", "Writer", "Screenplay", "Creator", "Executive Producer", "Producer",
  "Story", "Teleplay", "Showrunner",
]);
const creditLists = z.object({ cast: z.unknown().optional(), crew: z.unknown().optional() });
const rawPerson = z.object({ profile_path: z.unknown().optional() }).passthrough();

function validPeople<S extends z.ZodType>(value: unknown, schema: S): z.output<S>[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((value) => {
    const person = rawPerson.safeParse(value);
    if (!person.success) return [];
    const row = schema.safeParse({
      ...person.data,
      profilePath: tmdbImagePath.safeParse(person.data.profile_path).data ?? null,
    });
    return row.success ? [row.data] : [];
  });
}

export function parseTmdbCredits(value: unknown): DetailCredits {
  const lists = creditLists.safeParse(value).data;
  return {
    cast: validPeople(lists?.cast, castCredit).sort((a, b) => a.order - b.order).slice(0, maxCastCredits),
    crew: validPeople(lists?.crew, crewCredit).filter(({ job }) => coreJobs.has(job)).slice(0, maxCrewCredits),
  };
}
