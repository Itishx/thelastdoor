// Minimal Gemini REST client (server-side only; the API key never reaches the browser).
const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export const GEN_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash";
export const EMBED_MODEL = process.env.GEMINI_EMBED_MODEL || "gemini-embedding-001";

function apiKey() {
  const k = process.env.GEMINI_API_KEY;
  if (!k) throw new Error("GEMINI_API_KEY is not set");
  return k;
}

async function call(path: string, body: unknown, timeoutMs: number) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey() },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Gemini ${res.status}: ${json?.error?.message ?? res.statusText}`.slice(0, 200));
    return json;
  } catch (e: any) {
    if (e?.name === "AbortError") throw new Error(`Gemini timed out after ${timeoutMs}ms`);
    throw e;
  } finally {
    clearTimeout(t);
  }
}

/** Ask Gemini for JSON that matches `schema`. */
export async function generateJSON<T = any>(opts: {
  system: string;
  prompt: string;
  schema: object;
  temperature?: number;
  timeoutMs?: number;
}): Promise<T> {
  const json = await call(
    `${GEN_MODEL}:generateContent`,
    {
      systemInstruction: { parts: [{ text: opts.system }] },
      contents: [{ role: "user", parts: [{ text: opts.prompt }] }],
      generationConfig: {
        temperature: opts.temperature ?? 0.8,
        responseMimeType: "application/json",
        responseSchema: opts.schema,
      },
    },
    opts.timeoutMs ?? 7000
  );
  const text = json?.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? "").join("") ?? "";
  return JSON.parse(text);
}

export async function embed(texts: string[], taskType: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY", timeoutMs = 5000) {
  const json = await call(
    `${EMBED_MODEL}:batchEmbedContents`,
    {
      requests: texts.map((text) => ({
        model: `models/${EMBED_MODEL}`,
        content: { parts: [{ text }] },
        taskType,
        outputDimensionality: 256,
      })),
    },
    timeoutMs
  );
  return (json.embeddings as { values: number[] }[]).map((e) => e.values);
}
