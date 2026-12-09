import type { Finding } from '../reporting/schema.js';

export function finding(
  category: Finding['category'],
  id: string,
  source: string,
  title: string,
  description: string,
  fields: Partial<
    Omit<Finding, 'category' | 'id' | 'source' | 'title' | 'description'>
  > = {},
): Finding {
  return {
    category,
    id,
    source,
    title,
    description,
    severity: 'medium',
    confidence: 'observed',
    evidence: [],
    ...fields,
  };
}
