import { z } from 'zod';

export const launchQuerySchema = z.object({
  tgWebAppData: z.string().min(1).optional(),
  tgWebAppPlatform: z.string().min(1).optional(),
  tgWebAppVersion: z.string().min(1).optional(),
  tgWebAppStartParam: z.string().min(1).optional(),
});

export type LaunchQuery = z.infer<typeof launchQuerySchema>;

export function parseLaunchQuery(hash: string): LaunchQuery {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  return launchQuerySchema.parse(Object.fromEntries(params));
}
