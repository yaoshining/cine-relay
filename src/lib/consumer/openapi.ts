import { movieSearchInput, movieSearchResult, movieSearchResultWithImages } from "./movie-search-contract";
import { searchImagesParameter, tmdbImagePath } from "./search-images";
import { movieDetailImagesParameter } from "./movie-detail-images";
import { creditsParameter, detailCredits } from "./detail-credits";
import { tvPaths } from "./tv-contract";
import { personDetailResponse, personIdPath } from "./person-contract";
import { z } from "zod";

export const consumerMovieSchema = z.object({
  tmdbId: z.string().regex(/^[1-9][0-9]{0,18}$/),
  locale: z.enum(["zh-CN", "en-US"]),
  title: z.string(),
  originalTitle: z.string().nullable(),
  overview: z.string().nullable(),
  posterPath: z.string().nullable(),
  releaseDate: z.iso.date().nullable(),
  genreIds: z.array(z.number().int()),
  originalLanguage: z.string().nullable(),
  runtimeMinutes: z.number().int().nullable(),
  fetchedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  cache: z.enum(["hit", "refreshed", "stale"]),
  stale: z.boolean(),
});
export const consumerMovieWithCreditsSchema = consumerMovieSchema.extend({ credits: detailCredits });
const media = (schema: object) => ({ "application/json": { schema } });
const retryAfter = { description: "建议等待秒数。", schema: { type: "integer", minimum: 1 } };
const failure = (error: string, description: string) => ({ description, content: media({
  type: "object", required: ["error"], properties: { error: { type: "string", const: error } }, additionalProperties: false,
}) });

export const consumerOpenApi = {
  openapi: "3.1.0",
  info: { title: "CineRelay API", version: "1.0.0", description: "从服务端调用；不要将应用密钥嵌入网站或客户端。" },
  servers: [{ url: "/" }],
  components: { securitySchemes: { AppKey: { type: "http", scheme: "bearer" } } },
  security: [{ AppKey: [] }],
  paths: {
    ...tvPaths,
    "/api/v1/search/movie": {
      get: {
        operationId: "searchMovies",
        summary: "按片名搜索电影候选",
        description: "保留 TMDB 候选顺序。非空结果缓存 24 小时，空结果缓存 10 分钟；以候选的 tmdbId 查询电影详情。",
        security: [{ AppKey: [] }],
        parameters: [
          { in: "query", name: "query", required: true, schema: { type: "string" },
            description: "先 NFC 规范化、去首尾空白并合并连续空白，再校验长度为 1–120（UTF-16 代码单元）。" },
          { in: "query", name: "primary_release_year", description: "电影首映年份。", schema: z.toJSONSchema(movieSearchInput.shape.primary_release_year.unwrap()) },
          { in: "query", name: "lang", schema: z.toJSONSchema(movieSearchInput.shape.lang) },
          { in: "query", name: "page", schema: z.toJSONSchema(movieSearchInput.shape.page) },
          searchImagesParameter,
        ],
        responses: {
          200: { description: "有序候选、分页与缓存状态。", content: media(z.toJSONSchema(z.union([movieSearchResultWithImages, movieSearchResult]))) },
          400: failure("invalid_request", "搜索参数无效。"),
          401: { ...failure("unauthorized", "缺少有效服务端凭据。"), headers: { "WWW-Authenticate": { schema: { type: "string", const: "Bearer" } } } },
          429: { ...failure("rate_limited", "电影搜索、剧集与人物详情共用的应用请求额度已耗尽。"), headers: { "Retry-After": retryAfter } },
          503: { ...failure("unavailable", "暂不可用，按 Retry-After 重试。"), headers: { "Retry-After": retryAfter } },
        },
      },
    },
    "/api/v1/people/{personId}": {
      get: {
        operationId: "getPerson",
        summary: "获取人物详情与简介",
        description: "可使用电影或剧集演职人员的 id 查询。按请求语言独立缓存；cache=stale 表示临时失败时返回了保留期内的旧值。",
        parameters: [
          { in: "path", name: "personId", required: true, description: "正安全整数（最大 9007199254740991），按十进制传输，无前导零。",
            schema: z.toJSONSchema(personIdPath) },
          { in: "query", name: "lang", description: "可选，仅能指定一次；不接受其他查询参数。",
            schema: z.toJSONSchema(personDetailResponse.shape.locale.default("zh-CN")) },
        ],
        responses: {
          200: { description: "人物详情与缓存状态。", content: media(z.toJSONSchema(personDetailResponse)) },
          400: failure("invalid_request", "人物 ID 或查询参数无效。"),
          401: { ...failure("unauthorized", "缺少有效服务端凭据。"), headers: { "WWW-Authenticate": { schema: { type: "string", const: "Bearer" } } } },
          404: failure("not_found", "TMDB 人物不存在。"),
          429: { ...failure("rate_limited", "共享应用请求额度已耗尽。"), headers: { "Retry-After": retryAfter } },
          503: { ...failure("unavailable", "暂不可用，按 Retry-After 重试。"), headers: { "Retry-After": retryAfter } },
        },
      },
    },
    "/api/v1/movies/{tmdbId}": {
      get: {
        operationId: "getMovie",
        summary: "获取单部电影详情",
        description: "按语言精确查找缓存。cache=stale 表示返回了仍在保留期内的过期值。",
        security: [{ AppKey: [] }],
        parameters: [
          { in: "path", name: "tmdbId", required: true, description: "正整数 ID，按十进制字符串传输。",
            schema: { type: "string", pattern: "^[1-9][0-9]{0,18}$" } },
          { in: "query", name: "lang", schema: { type: "string", enum: ["zh-CN","en-US"], default: "zh-CN" } },
          creditsParameter,
          movieDetailImagesParameter,
        ],
        responses: {
          200: { description: "详情与缓存状态。", content: media(z.toJSONSchema(consumerMovieWithCreditsSchema.extend({ backdropPath: tmdbImagePath })
            .partial({ credits: true, backdropPath: true }))) },
          400: failure("invalid_request", "ID 或语言参数无效。"),
          401: { ...failure("unauthorized", "缺少有效服务端凭据。"), headers: { "WWW-Authenticate": { schema: { type: "string", const: "Bearer" } } } },
          404: failure("not_found", "电影不存在或已下架。"),
          503: { ...failure("unavailable", "暂不可用，按 Retry-After 重试。"), headers: { "Retry-After": retryAfter } },
        },
      },
    },
  },
};
