interface SimDevice {
  udid: string;
  name: string;
  isAvailable?: boolean;
  state?: string;
}

// Sort iOS runtime identifiers newest-first by their numeric parts
// ("...iOS-26-5" before "...iOS-18-3").
function compareRuntimeDesc(a: string, b: string): number {
  const nums = (s: string) => (s.match(/\d+/g) ?? []).map(Number);
  const [an, bn] = [nums(a), nums(b)];
  for (let i = 0; i < Math.max(an.length, bn.length); i++) {
    const d = (bn[i] ?? 0) - (an[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export function pickSimulatorUdid(listJson: string, simulatorName: string): string | null {
  const byRuntime = (JSON.parse(listJson).devices ?? {}) as Record<string, SimDevice[]>;
  const runtimes = Object.keys(byRuntime)
    .filter((r) => r.includes("iOS"))
    .sort(compareRuntimeDesc);
  for (const runtime of runtimes) {
    const hit = byRuntime[runtime]?.find(
      (d) => d.name === simulatorName && d.isAvailable !== false,
    );
    if (hit) return hit.udid;
  }
  return null;
}

export function statusBarOverrideArgs(udid: string): string[] {
  return [
    "status_bar",
    udid,
    "override",
    "--time",
    "9:41",
    "--batteryState",
    "charged",
    "--batteryLevel",
    "100",
    "--wifiMode",
    "active",
    "--wifiBars",
    "3",
    "--cellularMode",
    "active",
    "--cellularBars",
    "4",
    "--dataNetwork",
    "5g",
  ];
}
