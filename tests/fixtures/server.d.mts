export function fixture(
  port?: number,
): Promise<{ url: string; close(): Promise<void> }>;
