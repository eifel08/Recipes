/** Shared request shape for structured (JSON) generation. */
export interface StructuredRequest {
  system: string;
  /** JSON Schema (subset: type/properties/items/required/description). */
  schema: Record<string, unknown>;
  /** Name for the structured result (Claude tool name / OpenAI schema name). */
  schemaName: string;
  text: string;
  images?: { data: string; mimeType: string }[];
  temperature?: number;
  maxTokens?: number;
}

export interface ProviderSettings {
  apiKey: string;
  /** Preferred model, tried first. */
  model?: string;
}

export interface StructuredResult {
  /** The parsed JSON object. */
  data: unknown;
  model: string;
}
