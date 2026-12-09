import type { AuditConfig } from '../config/schema.js';

export function targetOrigins(config: AuditConfig) {
  return new Set([new URL(config.baseUrl).origin, ...config.authorizedOrigins]);
}

export function allowedUrl(value: string, origins: ReadonlySet<string>) {
  try {
    const url = new URL(value);
    return (
      origins.has(url.origin) &&
      !url.username &&
      !url.password &&
      /^https?:$/.test(url.protocol)
    );
  } catch {
    return false;
  }
}

export function safeUrl(value: string) {
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol)
      ? url.origin + url.pathname
      : url.protocol + '[redacted]';
  } catch {
    return value.split(/[?#]/)[0] ?? '';
  }
}

export function safeText(value: string) {
  return value
    .replace(/https?:\/\/[^\s"'<>\x60)\]]+/gi, safeUrl)
    .replace(/\b(Bearer\s+)\S+/gi, '$1[redacted]')
    .replace(
      /\b((?:authorization|cookie|token|password|api[-_]?key)\s*[:=]\s*)[^\s,;]+/gi,
      '$1[redacted]',
    )
    .slice(0, 2000);
}

export function errorInfo(error: unknown) {
  return {
    name: error instanceof Error ? error.name : 'Error',
    message: safeText(error instanceof Error ? error.message : String(error)),
  };
}
