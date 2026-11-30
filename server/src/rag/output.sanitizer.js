import { UnrecoverableError } from "bullmq";
import { containsSecrets } from "./secret.scanner.js";

const DANGEROUS_TAG_RE =
  /<\s*(script|iframe|object|embed|style|link|meta|form)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>|<\s*(script|iframe|object|embed|style|link|meta|form)\b[^>]*\/?>/gi;
const EVENT_HANDLER_RE = /\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;
const DANGEROUS_URI_RE =
  /\b(?:javascript|vbscript|data:text\/html):[^\s)"'>]*/gi;

/**
 * Strip unsafe HTML tags, inline event handlers, and javascript:/vbscript: URIs
 * from generated README markdown before committing.
 */
export function sanitizeOutput(readmeMarkdown) {
  if (!readmeMarkdown || typeof readmeMarkdown !== "string") return "";

  return (
    readmeMarkdown
      .replace(DANGEROUS_TAG_RE, "")
      .replace(EVENT_HANDLER_RE, "")
      .replace(DANGEROUS_URI_RE, "#blocked-uri")
      .trimEnd() + "\n"
  );
}

/**
 * Enforce zero leaked secrets in the final README output.
 */
export function assertNoSecretsInOutput(readmeMarkdown) {
  if (containsSecrets(readmeMarkdown)) {
    throw new UnrecoverableError(
      "Generated README contained potential secrets — commit aborted",
    );
  }
}

export { containsSecrets };
