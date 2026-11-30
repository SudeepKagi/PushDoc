import { isIgnoredPath, isLockfile } from "../utils/scan.filters.js";

const ENV_TEMPLATE_ALLOWLIST = new Set([
  ".env.example",
  ".env.sample",
  ".env.template",
]);

const SKIP_FILE_PATTERNS = [
  /(^|\/)\.env(\.[a-z0-9_-]+)?$/i,
  /\.env$/i,
  /private[_-]?key/i,
  /(^|\/)id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?$/i,
  /\.(?:pem|p12|pfx|key|jks|keystore)$/i,
  /\.min\.(?:js|mjs|cjs|css)$/i,
  /\.bundle\.(?:js|mjs|css)$/i,
  /\.map$/i,
  /\.(?:png|jpe?g|gif|webp|ico|svg|bmp|tiff|woff2?|ttf|eot|otf|pdf|zip|tar|gz|tgz|7z|rar|exe|dll|so|dylib|bin|wasm|sqlite3?|db|mp3|mp4|wav|avi|mov)$/i,
];

const PLACEHOLDER_TOKENS = new Set([
  "undefined",
  "null",
  "true",
  "false",
  "placeholder",
  "changeme",
  "example",
  "redacted",
  "your-key-here",
  "your-secret-here",
]);

// Patterns ordered from highest-specificity vendor tokens to generic key=value pairs.
const SECRET_PATTERNS = [
  {
    name: "private-key-block",
    re: /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/g,
  },
  {
    name: "private-key-header",
    re: /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/g,
  },
  {
    name: "aws-access-key",
    re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  },
  {
    name: "aws-secret-key",
    re: /(aws[_-]?secret(?:[_-]?access)?[_-]?key\s*[:=]\s*["']?)[A-Za-z0-9/+=]{40}(["']?)/gi,
    groupPreserve: true,
  },
  {
    name: "openai-key",
    re: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}\b/g,
  },
  {
    name: "github-token",
    re: /\b(?:gh[pousr]_[A-Za-z0-9_]{30,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
  },
  {
    name: "google-api-key",
    re: /\bAIza[0-9A-Za-z_-]{35}\b/g,
  },
  {
    name: "groq-key",
    re: /\bgsk_[A-Za-z0-9]{20,}\b/g,
  },
  {
    name: "resend-key",
    re: /\bre_[A-Za-z0-9_]{16,}\b/g,
  },
  {
    name: "slack-token",
    re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g,
  },
  {
    name: "jwt-bearer",
    re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  },
  {
    name: "connection-string-credentials",
    re: /\b((?:mongodb(?:\+srv)?|postgres(?:ql)?|mysql|redis(?:s)?):\/\/[^:\s/]+:)[^@\s]+(@)/gi,
    groupPreserve: true,
  },
  {
    name: "generic-secret-assignment",
    re: /((?:secret|password|passwd|api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|private[_-]?key)\s*[:=]\s*["'])([^"'\s]{10,})(["'])/gi,
    groupPreserve: true,
    skipIfPlaceholder: true,
  },
];

function isPlaceholderValue(value) {
  const lower = value.toLowerCase();
  if (PLACEHOLDER_TOKENS.has(lower)) return true;
  if (lower.startsWith("your-") || lower.startsWith("your_")) return true;
  if (lower.includes("<your") || lower.includes("${")) return true;
  if (lower.startsWith("[redacted")) return true;
  if (/^x{4,}$/i.test(lower) || /^\*{4,}$/.test(lower)) return true;
  return false;
}

/**
 * Determine whether a repository path must be completely excluded before
 * reading, chunking, embedding, or prompting.
 * Allows `.env.example` / `.env.sample` / `.env.template` so documented env
 * var names remain discoverable while real `.env*` files are blocked.
 */
export function shouldSkipFile(filePath) {
  if (!filePath || typeof filePath !== "string") return true;
  const normalized = filePath.replace(/\\/g, "/");
  const basename = normalized.split("/").pop()?.toLowerCase() || "";

  if (isIgnoredPath(normalized) || isLockfile(normalized)) {
    return true;
  }

  if (ENV_TEMPLATE_ALLOWLIST.has(basename)) {
    return false;
  }

  return SKIP_FILE_PATTERNS.some((pattern) => pattern.test(normalized));
}

/**
 * Scan text for credentials/secrets and redact them in-place.
 * Never returns raw secret substrings in `hits`.
 */
export function redactSecrets(content, filePath = "") {
  if (!content || typeof content !== "string") {
    return { redacted: "", hits: [], hasSecrets: false, filePath };
  }

  let redacted = content;
  const counts = new Map();

  const recordHit = (name) => {
    counts.set(name, (counts.get(name) ?? 0) + 1);
  };

  for (const rule of SECRET_PATTERNS) {
    const regex = new RegExp(rule.re.source, rule.re.flags);

    if (rule.groupPreserve) {
      redacted = redacted.replace(
        regex,
        (full, prefix, secretOrSuffix, suffix) => {
          // Two-group form: (prefix)(suffix) where secret is between them
          if (suffix === undefined) {
            recordHit(rule.name);
            return `${prefix}[REDACTED:${rule.name}]${secretOrSuffix}`;
          }
          // Three-group form: (prefix)(secret)(suffix)
          if (rule.skipIfPlaceholder && isPlaceholderValue(secretOrSuffix)) {
            return full;
          }
          recordHit(rule.name);
          return `${prefix}[REDACTED:${rule.name}]${suffix}`;
        },
      );
    } else {
      redacted = redacted.replace(regex, () => {
        recordHit(rule.name);
        return `[REDACTED:${rule.name}]`;
      });
    }
  }

  const hits = [...counts.entries()].map(([name, count]) => ({ name, count }));

  return {
    redacted,
    hits,
    hasSecrets: hits.length > 0,
    filePath,
  };
}

/**
 * Check whether generated output contains any unredacted secret patterns.
 */
export function containsSecrets(text) {
  if (!text || typeof text !== "string") return false;
  return redactSecrets(text).hasSecrets;
}
