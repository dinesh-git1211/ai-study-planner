/**
 * Server-only AI helpers (Gemini).
 *
 * Never imported from client code: the `.server.ts` extension is enforced by the
 * bundler. Every secret is read INSIDE the functions, never at module scope.
 *
 * Primary path: Lovable AI Gateway (Gemini). Fallback: direct Gemini API with
 * GEMINI_API_KEY. Every caller must supply a deterministic fallback value so the
 * product keeps working when AI is slow, rate-limited or unavailable.
 */

const GATEWAY_URL = "https://ai.gateway.lovable.dev/v1/chat/completions";
const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models";
export const MODEL = "google/gemini-3.7-flash";
const DIRECT_MODEL = "gemini-2.5-flash";

export class AIUnavailableError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "AIUnavailableError";
    this.status = status;
  }
}

function extractJson(text: string): unknown {
  const cleaned = text
    .replace(/^\s*```(?:json)?/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.search(/[[{]/);
    const end = Math.max(cleaned.lastIndexOf("}"), cleaned.lastIndexOf("]"));
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error("AI response was not valid JSON");
  }
}

async function callGateway(
  system: string,
  user: string,
  timeoutMs: number,
): Promise<string | null> {
  const apiKey = process.env["LOVABLE_API_KEY"];
  if (!apiKey) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(GATEWAY_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const body = await res.text();
      if (res.status === 429 || res.status === 402 || res.status === 403) {
        throw new AIUnavailableError(
          res.status === 429
            ? "AI is rate limited right now."
            : "AI credits/access unavailable for this workspace.",
          res.status,
        );
      }
      console.error(`[ai] gateway ${res.status}: ${body.slice(0, 400)}`);
      return null;
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return json.choices?.[0]?.message?.content ?? null;
  } catch (error) {
    if (error instanceof AIUnavailableError) throw error;
    console.error("[ai] gateway call failed", error);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function callGeminiDirect(
  system: string,
  user: string,
  timeoutMs: number,
): Promise<string | null> {
  const apiKey = process.env["GEMINI_API_KEY"];
  if (!apiKey) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${GEMINI_URL}/${DIRECT_MODEL}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      console.error(`[ai] direct gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
      return null;
    }
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? null;
  } catch (error) {
    console.error("[ai] direct gemini failed", error);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Ask Gemini for JSON. Returns `fallback` (and flags degraded=true) whenever the
 * model is unavailable or returns something unusable.
 */
export async function aiJson<T>(opts: {
  system: string;
  user: string;
  fallback: T;
  validate: (value: unknown) => T;
  timeoutMs?: number;
}): Promise<{ value: T; degraded: boolean; note?: string }> {
  const timeoutMs = opts.timeoutMs ?? 22_000;
  const system = `${opts.system}\n\nRespond with raw JSON only. No markdown fences, no commentary.`;

  let text: string | null = null;
  let note: string | undefined;
  try {
    text = await callGateway(system, opts.user, timeoutMs);
  } catch (error) {
    if (error instanceof AIUnavailableError) note = error.message;
    else throw error;
  }
  if (!text) {
    text = await callGeminiDirect(system, opts.user, timeoutMs);
  }
  if (!text) {
    return { value: opts.fallback, degraded: true, note: note ?? "AI unavailable" };
  }

  try {
    return { value: opts.validate(extractJson(text)), degraded: false };
  } catch (error) {
    console.error("[ai] invalid AI payload", error);
    return { value: opts.fallback, degraded: true, note: "AI returned an unusable response" };
  }
}
