import { z } from 'zod';
import { parseTmdbCredits } from './credits';
import { TmdbRequestError, type createTmdbTransport } from './movie-client';
import { searchParams, seriesDetail, episodeDetail, searchResultWithImages, seriesId, locale, tvImagePath } from '../consumer/tv-contract';

const date = z.union([z.iso.date(), z.literal('')]).nullish().transform(v => v || null);
const show = z.object({id: z.int().positive(), name:z.string(), original_name:z.string(), overview:z.string().nullish(), first_air_date:date});
const summary = (r:z.infer<typeof show>)=>({seriesId:String(r.id), name:r.name, originalName:r.original_name, firstAirDate:r.first_air_date, overview:r.overview??null});
// An invalid image must not invalidate otherwise usable upstream metadata.
const image = z.unknown().optional().transform(v => tvImagePath.safeParse(v).data ?? null);
const listing=z.object({page:z.int().positive(),total_pages:z.int().nonnegative(),total_results:z.int().nonnegative(),results:z.array(show.extend({poster_path:image})).max(100)});
const details=show.extend({
  poster_path:image,backdrop_path:image,credits:z.unknown().optional(),
  seasons:z.array(z.object({season_number:z.int().nonnegative(),name:z.string(),episode_count:z.int().nonnegative(),poster_path:image,overview:z.string().nullish()})),
});
const episode=z.object({season_number:z.int().nonnegative(), episode_number:z.int().positive(), name:z.string(), overview:z.string().nullish(),air_date:date,still_path:image});
function checked<S extends z.ZodType>(schema:S,value:unknown):z.output<S>{const v=schema.safeParse(value);if(!v.success)throw new TmdbRequestError('invalid_response');return v.data;}
export type TvSearchPage=z.infer<typeof searchResultWithImages>['results'];
export function tvClient(request:ReturnType<typeof createTmdbTransport>){return {
  async search(input:z.infer<typeof searchParams>){
    const s=searchParams.parse(input),params=new URLSearchParams({query:s.query,language:s.lang,page:String(s.page),include_adult:'false'});
    if(s.first_air_date_year)params.set('first_air_date_year',String(s.first_air_date_year));
    const r=checked(listing,await request('/search/tv',params));if(r.page!==s.page)throw new TmdbRequestError('invalid_response');
    return {page:r.page,totalPages:r.total_pages,totalResults:r.total_results,results:r.results.map(show=>({...summary(show),posterPath:show.poster_path})),locale:s.lang};
  },
  async series(id:string,lang:z.infer<typeof locale>){
    const r=checked(details,await request(`/tv/${seriesId.parse(id)}`,new URLSearchParams({language:locale.parse(lang),append_to_response:'credits'})));
    if(String(r.id)!==id)throw new TmdbRequestError('invalid_response');
    const detail=checked(seriesDetail.omit({cache:true}),{
      ...summary(r),locale:lang,posterPath:r.poster_path,backdropPath:r.backdrop_path,
      seasons:r.seasons.map(s=>({seasonNumber:s.season_number,name:s.name,episodeCount:s.episode_count,posterPath:s.poster_path,
        ...(s.overview===undefined?{}:{overview:s.overview})})),
    });
    return {...detail,credits:parseTmdbCredits(r.credits)};
  },
  async episode(id:string,s:number,e:number,lang:z.infer<typeof locale>){
    const r=checked(episode,await request(`/tv/${seriesId.parse(id)}/season/${z.int().nonnegative().parse(s)}/episode/${z.int().positive().parse(e)}`,new URLSearchParams({language:locale.parse(lang)})));
    if(r.season_number!==s||r.episode_number!==e)throw new TmdbRequestError('invalid_response');
    return checked(episodeDetail.omit({cache:true}),{seriesId:id,locale:lang,seasonNumber:s,episodeNumber:e,name:r.name,airDate:r.air_date,overview:r.overview??null,stillPath:r.still_path});
  }
};}
