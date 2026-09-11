import type { PortfolioApp } from "./manifest.js";

export interface AppResult {
  name: string;
  ok: boolean;
  error?: string;
}

export type AppRunner = (app: PortfolioApp) => Promise<boolean>;

/**
 * Run every app through `run`, catching per-app errors so one broken app never
 * aborts the batch. Aggregate `ok` is true only when all apps passed.
 */
export async function runPortfolio(
  apps: PortfolioApp[],
  run: AppRunner,
): Promise<{ results: AppResult[]; ok: boolean }> {
  const results: AppResult[] = [];
  for (const app of apps) {
    try {
      results.push({ name: app.name, ok: await run(app) });
    } catch (e) {
      results.push({ name: app.name, ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { results, ok: results.every((r) => r.ok) };
}
