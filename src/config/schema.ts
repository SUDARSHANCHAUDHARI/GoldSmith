import { z } from "zod";
import { KNOWN_DEVICE_KEYS } from "../registry/devices.js";

const localized = z.record(z.string(), z.string());

// Scene/segment ids and locales become file and directory names under outDir,
// so they must be one plain path segment (no "/", "\", ".." or leading dot).
const pathSegment = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, "must be letters, digits, '.', '_' or '-'")
  .refine((s) => !s.includes(".."), "must not contain '..'");

// Flow names resolve under flowsDir; sub-folders are fine, escaping it is not.
const flowName = z
  .string()
  .min(1)
  .refine(
    (s) => !s.startsWith("/") && !s.includes("\\") && !s.split("/").includes(".."),
    "must be a relative path inside flowsDir",
  );

const screenshotScene = z.object({
  kind: z.literal("screenshot"),
  id: pathSegment,
  flow: flowName,
  headline: localized.optional(),
  subhead: localized.optional(),
});

const previewScene = z.object({
  kind: z.literal("preview"),
  id: pathSegment,
  segments: z
    .array(
      z.object({
        id: pathSegment,
        flow: flowName,
        holdSeconds: z.number().positive().optional(),
      }),
    )
    .min(1),
});

export const ConfigSchema = z
  .object({
    devices: z.array(z.enum(KNOWN_DEVICE_KEYS as [string, ...string[]])).min(1),
    locales: z.array(pathSegment.refine((s) => s.length >= 2, "must be at least 2 characters")).min(1),
    appearance: z.enum(["light", "dark"]).default("light"),
    flowsDir: z.string().default(".maestro/flows"),
    outDir: z.string().default("out"),
    android: z
      .object({ appPath: z.string().min(1), applicationId: z.string().min(1) })
      .optional(),
    ios: z.object({ appPath: z.string().min(1), bundleId: z.string().min(1) }).optional(),
    theme: z
      .object({
        background: z.string().default("linear-gradient(160deg,#E8F1FF,#FFFFFF)"),
        headlineColor: z.string().default("#0E1B2A"),
        subheadColor: z.string().default("#5A6A7D"),
        fontFamily: z.string().optional(),
        frameStyle: z.enum(["bezel", "screen-only"]).optional(),
        deviceWidthRatio: z.number().positive().max(1).default(0.82),
        copyHeightRatio: z.number().positive().max(0.6).default(0.22),
      })
      .strict()
      .prefault({}),
    scenes: z.array(z.union([screenshotScene, previewScene])).min(1),
  })
  .strict();

export type RawConfig = z.infer<typeof ConfigSchema>;
export type Scene = RawConfig["scenes"][number];
export type Theme = RawConfig["theme"];
