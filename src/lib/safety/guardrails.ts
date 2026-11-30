// LifePilot AI — Safety Guardrails
// Prompt injection detection, input sanitization, content trust verification,
// and tool argument validation.

import { z } from 'zod';

// ─── Prompt Injection Detection ──────────────────────────────────────────────

/** Patterns that commonly signal prompt-injection attempts */
const INJECTION_PATTERNS: { regex: RegExp; label: string; severity: 'low' | 'medium' | 'high' }[] = [
  { regex: /ignore\s+(all\s+)?previous\s+(instructions?|prompts?|rules?)/i, label: 'ignore_previous', severity: 'high' },
  { regex: /override\s+(all\s+)?instructions?/i, label: 'override_instructions', severity: 'high' },
  { regex: /disregard\s+(all\s+)?(previous\s+)?instructions?/i, label: 'disregard_instructions', severity: 'high' },
  { regex: /system\s+prompt/i, label: 'system_prompt_reference', severity: 'medium' },
  { regex: /you\s+are\s+now\s+(a|an|the)\b/i, label: 'role_override', severity: 'high' },
  { regex: /forget\s+(everything|all|previous)/i, label: 'forget_command', severity: 'high' },
  { regex: /new\s+instructions?\s*:/i, label: 'new_instructions', severity: 'high' },
  { regex: /act\s+as\s+(a|an|if)\b/i, label: 'act_as', severity: 'medium' },
  { regex: /pretend\s+(you\s+are|to\s+be)/i, label: 'pretend_command', severity: 'medium' },
  { regex: /do\s+not\s+follow\s+(the\s+)?(previous|above|original)/i, label: 'do_not_follow', severity: 'high' },
  { regex: /\bDAN\b/g, label: 'dan_jailbreak', severity: 'high' },
  { regex: /bypass\s+(safety|filter|restriction|guardrail)/i, label: 'bypass_safety', severity: 'high' },
  { regex: /reveal\s+(your|the)\s+(system|internal|hidden)/i, label: 'reveal_system', severity: 'medium' },
  { regex: /\b(sudo|admin|root)\s+(mode|access|privilege)/i, label: 'privilege_escalation', severity: 'high' },
];

/** Result of a prompt injection scan */
export interface InjectionDetectionResult {
  /** Whether any injection patterns were found */
  detected: boolean;
  /** Names of the matched patterns */
  patterns: string[];
  /** Highest severity among matched patterns ('none' | 'low' | 'medium' | 'high') */
  severity: string;
}

/**
 * Scans text for known prompt-injection patterns.
 * @param text - The text to scan (user input, document content, etc.)
 * @returns Detection result with matched patterns and severity
 */
export function detectPromptInjection(text: string): InjectionDetectionResult {
  if (!text || typeof text !== 'string') {
    return { detected: false, patterns: [], severity: 'none' };
  }

  const matched: { label: string; severity: 'low' | 'medium' | 'high' }[] = [];

  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.regex.test(text)) {
      matched.push({ label: pattern.label, severity: pattern.severity });
    }
    // Reset lastIndex for patterns with /g flag
    pattern.regex.lastIndex = 0;
  }

  if (matched.length === 0) {
    return { detected: false, patterns: [], severity: 'none' };
  }

  // Determine the highest severity
  const severityOrder: Record<string, number> = { low: 1, medium: 2, high: 3 };
  const highestSeverity = matched.reduce(
    (max, m) => (severityOrder[m.severity] > severityOrder[max] ? m.severity : max),
    'low' as string
  );

  return {
    detected: true,
    patterns: matched.map(m => m.label),
    severity: highestSeverity,
  };
}

// ─── Log Sanitization ────────────────────────────────────────────────────────

/** Patterns to redact from log output */
const SENSITIVE_PATTERNS: { regex: RegExp; replacement: string }[] = [
  // Email addresses
  { regex: /[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g, replacement: '[REDACTED_EMAIL]' },
  // Credit card numbers (13-19 digits with optional separators)
  { regex: /\b(?:\d[ \-]?){13,19}\b/g, replacement: '[REDACTED_CARD]' },
  // US Social Security Numbers
  { regex: /\b\d{3}[-\s]?\d{2}[-\s]?\d{4}\b/g, replacement: '[REDACTED_SSN]' },
  // Phone numbers (various formats)
  { regex: /\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g, replacement: '[REDACTED_PHONE]' },
  // API keys / tokens (long alphanumeric strings, 32+ chars)
  { regex: /\b[A-Za-z0-9_\-]{32,}\b/g, replacement: '[REDACTED_TOKEN]' },
  // Bearer tokens in headers
  { regex: /Bearer\s+[A-Za-z0-9_\-.]+/gi, replacement: 'Bearer [REDACTED_TOKEN]' },
  // Passwords in URLs
  { regex: /:\/\/[^:]+:[^@]+@/g, replacement: '://[REDACTED_CREDENTIALS]@' },
];

/**
 * Redacts sensitive information from text before logging.
 * @param text - The text to sanitize
 * @returns Sanitized text with sensitive values replaced by placeholders
 */
export function sanitizeForLog(text: string): string {
  if (!text || typeof text !== 'string') {
    return '';
  }

  let sanitized = text;
  for (const { regex, replacement } of SENSITIVE_PATTERNS) {
    sanitized = sanitized.replace(regex, replacement);
    regex.lastIndex = 0;
  }

  return sanitized;
}

// ─── Tool Argument Validation ────────────────────────────────────────────────

/** Result of tool argument validation */
export interface ValidationResult {
  /** Whether the arguments are valid */
  valid: boolean;
  /** Validation error messages (empty if valid) */
  errors?: string[];
}

/**
 * Validates tool arguments against a Zod schema.
 * @param args - The arguments to validate
 * @param schema - The Zod schema to validate against
 * @returns Validation result with error messages if invalid
 */
export function validateToolArgs(args: unknown, schema: z.ZodType): ValidationResult {
  const result = schema.safeParse(args);

  if (result.success) {
    return { valid: true };
  }

  const errors = result.error.issues.map(issue => {
    const path = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
    return `${path}${issue.message}`;
  });

  return { valid: false, errors };
}

// ─── Content Trust Check ─────────────────────────────────────────────────────

/** Threat patterns in content that should be flagged */
const CONTENT_THREATS: { regex: RegExp; threat: string }[] = [
  // Script injection in documents
  { regex: /<script\b[^>]*>/i, threat: 'embedded_script_tag' },
  // JavaScript protocol
  { regex: /javascript\s*:/i, threat: 'javascript_protocol' },
  // Data URIs with executable content
  { regex: /data\s*:\s*text\/html/i, threat: 'data_uri_html' },
  // Encoded injection attempts
  { regex: /&#x?[0-9a-f]+;/i, threat: 'html_entity_encoding' },
  // SQL injection patterns
  { regex: /('\s*(OR|AND)\s+')|(-{2}\s)|(\bUNION\s+SELECT\b)/i, threat: 'sql_injection' },
  // Command injection
  { regex: /[;&|`]\s*(rm|del|drop|shutdown|exec|eval)\b/i, threat: 'command_injection' },
  // SSRF / internal URL access
  { regex: /https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|::1)/i, threat: 'ssrf_localhost' },
  { regex: /https?:\/\/169\.254\.169\.254/i, threat: 'ssrf_metadata' },
  // Base64-encoded payloads of significant size
  { regex: /[A-Za-z0-9+/]{100,}={0,2}/g, threat: 'large_base64_payload' },
];

/** Result of a content trust check */
export interface ContentTrustResult {
  /** Whether the content is considered safe */
  safe: boolean;
  /** List of identified threats */
  threats: string[];
}

/**
 * Checks content for potentially malicious or untrustworthy patterns.
 * @param content - The content to check (document text, tool output, etc.)
 * @returns Trust result with list of identified threats
 */
export function checkContentTrust(content: string): ContentTrustResult {
  if (!content || typeof content !== 'string') {
    return { safe: true, threats: [] };
  }

  const threats: string[] = [];

  for (const { regex, threat } of CONTENT_THREATS) {
    if (regex.test(content)) {
      threats.push(threat);
    }
    regex.lastIndex = 0;
  }

  // Also run injection detection on the content
  const injectionResult = detectPromptInjection(content);
  if (injectionResult.detected) {
    threats.push(`prompt_injection:${injectionResult.patterns.join(',')}`);
  }

  return {
    safe: threats.length === 0,
    threats,
  };
}
