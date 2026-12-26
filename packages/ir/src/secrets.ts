/* Secret detection (§22.4, ADR-003). Used twice: adapters redact, the validator refuses. */
const PATTERNS: [string, RegExp][] = [
  ["private key", /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/],
  ["AWS access key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["Stripe secret key", /\b[sr]k_(?:live|test)_[0-9A-Za-z]{16,}\b/],
  ["GitHub token", /\bgh[pousr]_[0-9A-Za-z]{30,}\b/],
  ["Slack token", /\bxox[abprs]-[0-9A-Za-z-]{10,}\b/],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["JSON Web Token", /\beyJ[0-9A-Za-z_-]{10,}\.eyJ[0-9A-Za-z_-]{10,}\.[0-9A-Za-z_-]{10,}/],
  ["password hash", /\$(?:2[aby]|wp\$2y)\$\d{2}\$[./0-9A-Za-z]{50,}|\$P\$[./0-9A-Za-z]{31}/],
  ["credentials in URL", /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@"'<>]+:[^\s/@"'<>]+@/i],
  [
    "secret in query string",
    /[?&;](?:access_token|api_?key|secret|password|passwd|auth_token|sig(?:nature)?)=[^&\s"'<>]{8,}/i,
  ],
];
export const SECRET_KEY_NAME =
  /^(?:password|passwd|pwd|secret|client_?secret|api_?key|access_?token|refresh_?token|auth_?token|private_?key|authorization|cookie|session_?id)$/i;

export const findSecret = (s: string): string | null =>
  PATTERNS.find(([, re]) => re.test(s))?.[0] ?? null;

export function redactSecrets(s: string): { text: string; found: string[] } {
  const found: string[] = [];
  let text = s;
  for (const [name, re] of PATTERNS)
    text = text.replace(new RegExp(re.source, re.flags.includes("i") ? "gi" : "g"), () => {
      found.push(name);
      return "[redacted]";
    });
  return { text, found };
}
