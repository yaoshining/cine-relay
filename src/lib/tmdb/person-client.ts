import { z } from "zod";
import { personDetailSchema } from "../consumer/person-contract";
import { TmdbRequestError, type createTmdbTransport } from "./movie-client";

// PostgreSQL JSONB cannot store NUL or unpaired surrogates.
const safeText = z.string().refine(value => !value.includes("\0") && !/[\uD800-\uDFFF]/u.test(value)).trim();
const rawPerson = z.object({
  id: personDetailSchema.shape.personId,
  name: safeText.pipe(personDetailSchema.shape.name),
  biography: safeText.nullish(),
  profile_path: personDetailSchema.shape.profilePath.catch(null),
});

export function personClient(request: ReturnType<typeof createTmdbTransport>) {
  return async (personId: number, locale: z.infer<typeof personDetailSchema.shape.locale>) => {
    const response = await request(`/person/${personId}`, new URLSearchParams({ language: locale }));
    const result = rawPerson.safeParse(response);
    if (!result.success || result.data.id !== personId) throw new TmdbRequestError("invalid_response");
    return {
      personId,
      locale,
      name: result.data.name,
      biography: result.data.biography || null,
      profilePath: result.data.profile_path,
    };
  };
}
