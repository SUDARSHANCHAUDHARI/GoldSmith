export function parseAdbSerials(stdout: string): string[] {
  return stdout
    .split("\n")
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter((parts) => parts[1] === "device")
    .map((parts) => parts[0]!);
}

export const DEMO_ENABLE_SETTING = ["settings", "put", "global", "sysui_demo_allowed", "1"];

const B = (...args: string[]) => ["am", "broadcast", "-a", "com.android.systemui.demo", ...args];

// Marketing status bar: 9:41, full battery (unplugged), wifi-only, no
// notification icons. Idempotent — re-sending re-pins mid-capture.
export function demoBroadcasts(): string[][] {
  return [
    B("-e", "command", "enter"),
    B("-e", "command", "clock", "-e", "hhmm", "0941"),
    B("-e", "command", "battery", "-e", "level", "100", "-e", "plugged", "false"),
    B("-e", "command", "network", "-e", "wifi", "show", "-e", "level", "4", "-e", "fully", "true"),
    B("-e", "command", "network", "-e", "mobile", "hide"),
    B("-e", "command", "notifications", "-e", "visible", "false"),
  ];
}
