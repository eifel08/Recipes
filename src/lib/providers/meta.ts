/** AI providers the app can use. No imports, so tests and any module can use it. */

export type Provider = "claude" | "gemini" | "openai";

export interface ProviderInfo {
  id: Provider;
  /** Name shown in the UI. */
  name: string;
  company: string;
  /** Where to create an API key. */
  keyUrl: string;
  keySite: string;
  /** Shape of a key, for the input placeholder. */
  placeholder: string;
  /** Models tried in order (after the user's preferred model, if any). */
  defaultModels: string[];
  /** Short Hebrew note shown next to the provider. */
  note: string;
}

export const PROVIDERS: Record<Provider, ProviderInfo> = {
  claude: {
    id: "claude",
    name: "Claude",
    company: "Anthropic",
    keyUrl: "https://console.anthropic.com/settings/keys",
    keySite: "Anthropic Console",
    placeholder: "sk-ant-…",
    defaultModels: ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-sonnet-4-5", "claude-haiku-4-5"],
    note: "מצוין בקריאת כתב יד ובעברית",
  },
  gemini: {
    id: "gemini",
    name: "Gemini",
    company: "Google",
    keyUrl: "https://aistudio.google.com/apikey",
    keySite: "Google AI Studio",
    placeholder: "AIza…",
    defaultModels: ["gemini-3.8-flash", "gemini-4-hydrogen", "gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"],
    note: "יש מסלול חינמי",
  },
  openai: {
    id: "openai",
    name: "OpenAI",
    company: "OpenAI",
    keyUrl: "https://platform.openai.com/api-keys",
    keySite: "OpenAI Platform",
    placeholder: "sk-…",
    defaultModels: ["gpt-4o-mini", "gpt-4o"],
    note: "GPT-4o",
  },
};

/** Display order: Claude first. */
export const PROVIDER_ORDER: Provider[] = ["claude", "gemini", "openai"];

/** Model chain: preferred model (if set) then the provider's defaults, without duplicates. */
export function modelChain(provider: Provider, preferred?: string): string[] {
  const first = preferred?.trim().replace(/^models\//, "");
  return [...new Set([first, ...PROVIDERS[provider].defaultModels].filter((m): m is string => Boolean(m)))];
}
