import { basename } from "node:path";

export class SecretPathError extends Error {
  constructor(public path: string) {
    super(`Refusing to touch a secret-bearing path: ${path}`);
    this.name = "SecretPathError";
  }
}

const DENIED_BASENAME = [
  /\.jks$/i,
  /\.keystore$/i,
  /\.pem$/i,
  /^keystore\.properties$/i,
  /^signing\.properties$/i,
  /^local\.properties$/i,
  /^google-services.*\.json$/i,
];

const DENIED_ENV = (b: string) => /^\.env(\..+)?$/i.test(b) && b.toLowerCase() !== ".env.example";
const DENIED_DIR = [/(^|\/)\.ssh(\/|$)/i, /(^|\/)\.aws(\/|$)/i];

export function isDeniedPath(p: string): boolean {
  const b = basename(p);
  if (DENIED_BASENAME.some((r) => r.test(b))) return true;
  if (DENIED_ENV(b)) return true;
  if (DENIED_DIR.some((r) => r.test(p))) return true;
  return false;
}

export function assertSafePath(p: string): void {
  if (isDeniedPath(p)) throw new SecretPathError(p);
}

export interface SecretFinding {
  where: string;
  detail: string;
}

// Built from a concatenated string so the source file carries no literal
// PEM header (which would trip secret scanners over this repo itself).
const PEM_RE = new RegExp("-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE " + "KEY-----");

const CONTENT_PATTERNS: Array<[RegExp, string]> = [
  [PEM_RE, "PEM private key block"],
  [/\bAKIA[0-9A-Z]{16}\b/, "AWS access key id"],
  [/\bAIza[0-9A-Za-z\-_]{35}\b/, "Google API key"],
  [/\bghp_[0-9A-Za-z]{36}\b/, "GitHub token"],
];

export function scanContent(text: string, where: string): SecretFinding[] {
  const out: SecretFinding[] = [];
  for (const [re, detail] of CONTENT_PATTERNS) if (re.test(text)) out.push({ where, detail });
  return out;
}
