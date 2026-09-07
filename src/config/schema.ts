import { z } from "zod";
import { KNOWN_DEVICE_KEYS } from "../registry/devices.js";

const localized = z.record(z.string(), z.string());

const screenshotScene = z.object({
  kind: z.literal("screenshot"),
  id: z.string().min(1),
  flow: z.string().min(1),
  headline: localized.optional(),
  subhead: localized.optional(),
});

const previewScene = z.object({
  kind: z.literal("preview"),
  id: z.string().min(1),
  segments: z
    .array(
      z.object({
        id: z.string().min(1),
        flow: z.string().min(1),
        holdSeconds: z.number().positive().optional(),
      }),
    )
    .min(1),
});

export const ConfigSchema = z
  .object({
    devices: z.array(z.enum(KNOWN_DEVICE_KEYS as [string, ...string[]])).min(1),
    locales: z.array(z.string().min(2)).min(1),
    appearance: z.enum(["light", "dark"]).default("light"),
    flowsDir: z.string().default(".maestro/flows"),
    outDir: z.string().default("out"),
    android: z
      .object({ appPath: z.string().min(1), applicationId: z.string().min(1) })
      .optional(),
    ios: z.object({ appPath: z.string().min(1), bundleId: z.string().min(1) }).optional(),
    scenes: z.array(z.union([screenshotScene, previewScene])).min(1),
  })
  .strict();

export type RawConfig = z.infer<typeof ConfigSchema>;
export type Scene = RawConfig["scenes"][number];
