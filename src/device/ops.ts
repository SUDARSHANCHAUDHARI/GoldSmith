export interface DeviceOps {
  resolveUdid(key: string): Promise<string>;
  prepare(key: string, udid: string, appearance: "light" | "dark"): Promise<void>;
  installApp(udid: string, apkPath: string, appId: string): Promise<void>;
  pinStatusBar(key: string, udid: string): Promise<void>;
  screenshot(udid: string, outFile: string): Promise<void>;
  recordWhile(udid: string, outFile: string, body: () => Promise<void>): Promise<void>;
}
