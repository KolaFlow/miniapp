import { z } from 'zod';

// 发现页筛选参数与旧版深链键（view/cat/status/q/channel/cal）刻意错开命名，
// 避免命中 legacyBounceUrl 的旧深链回跳判定；旧键回跳旧入口是 R0-03 固化契约。
export const exploreStatusSchema = z.enum(['all', 'new', 'updated', 'beta', 'favs']).catch('all');

export const exploreChannelSchema = z.enum(['stable', 'beta']).catch('stable');

export const exploreSearchSchema = z.object({
  s: exploreStatusSchema,
  ch: exploreChannelSchema,
  kw: z.string().trim().min(1).max(64).optional().catch(undefined),
  day: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .catch(undefined),
});

export type ExploreSearch = z.infer<typeof exploreSearchSchema>;
