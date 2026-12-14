import "server-only";

// Free, local AI through Ollama (https://ollama.com). Reports never leave the machine running Ollama.
export const ollamaUrl = () => (process.env.OLLAMA_URL || "http://127.0.0.1:11434").replace(/\/$/, "");
export const ollamaModel = () => process.env.OLLAMA_MODEL || "";

export class OllamaError extends Error {}

type Msg = { role: "system" | "user"; content: string; images?: string[] };

const capCache = new Map<string, string[]>();
/** What the model can do, e.g. ["completion", "vision", "thinking"]. */
export async function ollamaCapabilities(): Promise<string[]> {
  const m = ollamaModel();
  if (capCache.has(m)) return capCache.get(m)!;
  try {
    const r = await fetch(`${ollamaUrl()}/api/show`, { method: "POST", body: JSON.stringify({ model: m }), signal: AbortSignal.timeout(10_000) });
    const caps = r.ok ? (((await r.json()) as { capabilities?: string[] }).capabilities ?? []) : [];
    if (r.ok) capCache.set(m, caps);
    return caps;
  } catch {
    return [];
  }
}

/** One chat call. With `schema`, Ollama constrains the reply to that JSON schema. */
export async function ollamaChat(messages: Msg[], opts: { schema?: object; numCtx?: number; timeoutMs?: number } = {}): Promise<string> {
  const caps = await ollamaCapabilities();
  let res: Response;
  try {
    res = await fetch(`${ollamaUrl()}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(opts.timeoutMs ?? 280_000),
      body: JSON.stringify({
        model: ollamaModel(),
        messages,
        stream: false,
        ...(caps.includes("thinking") ? { think: false } : {}),
        format: opts.schema,
        keep_alive: "15m",
        options: { temperature: 0, num_ctx: opts.numCtx ?? 12288 },
      }),
    });
  } catch (e) {
    if ((e as Error).name === "TimeoutError") throw new OllamaError("The local AI model took too long. Try a shorter file, or a smaller model.");
    throw new OllamaError(`Couldn't reach Ollama at ${ollamaUrl()}. Is it running?`);
  }
  const j = (await res.json().catch(() => ({}))) as { message?: { content?: string }; error?: string };
  if (!res.ok) {
    if (res.status === 404) throw new OllamaError(`The model "${ollamaModel()}" isn't downloaded in Ollama. Run: ollama pull ${ollamaModel()}`);
    throw new OllamaError("Ollama error: " + (j.error || res.status));
  }
  return j.message?.content ?? "";
}
