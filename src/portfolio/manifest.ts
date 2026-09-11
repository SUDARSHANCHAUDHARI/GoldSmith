import { basename, dirname, resolve } from "node:path";
import { parse } from "yaml";
import { z } from "zod";

export interface PortfolioApp {
  name: string;
  config: string;
}

const Schema = z
  .object({
    apps: z
      .array(z.object({ name: z.string().min(1).optional(), config: z.string().min(1) }))
      .min(1),
  })
  .strict();

export function parsePortfolio(yamlText: string, manifestPath: string): PortfolioApp[] {
  let parsed: unknown;
  try {
    parsed = parse(yamlText);
  } catch (e) {
    throw new Error(`Portfolio manifest is not valid YAML: ${(e as Error).message}`);
  }
  const r = Schema.safeParse(parsed);
  if (!r.success) {
    throw new Error(
      `Portfolio manifest invalid: ${r.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`,
    );
  }
  const root = dirname(resolve(manifestPath));
  return r.data.apps.map((a) => {
    const config = resolve(root, a.config);
    return { name: a.name ?? basename(dirname(config)), config };
  });
}
