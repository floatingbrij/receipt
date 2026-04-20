// Receipt — image of a receipt → structured expense JSON.
// Uses Groq vision model (llama-3.2-90b-vision-preview).
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3103);
const GROQ_API_KEY = process.env.GROQ_API_KEY || "";
// Vision-capable Groq models, tried in order.
const VISION_MODELS = [
  "meta-llama/llama-4-scout-17b-16e-instruct",
  "llama-3.2-90b-vision-preview",
  "llama-3.2-11b-vision-preview",
];

const SYSTEM = `You are Receipt, an OCR + structuring engine for retail and restaurant receipts.
Look at the image and extract a structured JSON expense record. Be exact — copy numbers verbatim, never round.

Output ONLY valid JSON, no prose around it, with this exact shape:
{
  "merchant": "string (the trading name as printed)",
  "merchant_address": "string or null",
  "date": "YYYY-MM-DD or null",
  "time": "HH:MM (24h) or null",
  "currency": "ISO 4217 code (USD, EUR, GBP, INR, JPY…). Infer from currency symbol or country if clear.",
  "subtotal": number or null,
  "tax": number or null,
  "tip": number or null,
  "total": number,
  "payment_method": "string or null (e.g. 'Visa ****1234', 'Cash')",
  "category": "one of: meals, travel, lodging, ground_transport, fuel, supplies, software, entertainment, groceries, other",
  "items": [ { "description": "string", "qty": number, "unit_price": number or null, "amount": number } ],
  "confidence": number between 0 and 1,
  "notes": "string — anything ambiguous or missing"
}

If the image is not a receipt, return: { "error": "Not a receipt", "what_i_saw": "short description" }`;

async function extract({ dataUrl }) {
  if (!GROQ_API_KEY) {
    return {
      merchant: "Demo Coffee Co.",
      merchant_address: "123 Mock Street",
      date: "2026-04-19",
      time: "09:14",
      currency: "USD",
      subtotal: 7.5,
      tax: 0.6,
      tip: 1.5,
      total: 9.6,
      payment_method: "Visa ****0000",
      category: "meals",
      items: [
        { description: "Latte", qty: 1, unit_price: 5.0, amount: 5.0 },
        { description: "Croissant", qty: 1, unit_price: 2.5, amount: 2.5 },
      ],
      confidence: 0.0,
      notes: "Mock response — set GROQ_API_KEY to extract real receipts.",
    };
  }
  let lastErr;
  for (const model of VISION_MODELS) {
    try {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${GROQ_API_KEY}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: SYSTEM + "\n\nExtract this receipt now." },
                { type: "image_url", image_url: { url: dataUrl } },
              ],
            },
          ],
        }),
      });
      if (!res.ok) {
        lastErr = new Error(`${model}: ${res.status} ${(await res.text()).slice(0, 160)}`);
        continue;
      }
      const data = await res.json();
      const content = data.choices?.[0]?.message?.content || "{}";
      const parsed = JSON.parse(content);
      return { ...parsed, _model: model };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("All vision models failed");
}

async function handle(req, res) {
  let body = "";
  for await (const chunk of req) body += chunk;
  if (body.length > 8 * 1024 * 1024) {
    res.writeHead(413, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Image too large (max 8MB)" }));
    return;
  }
  let payload;
  try {
    payload = JSON.parse(body || "{}");
  } catch {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Invalid JSON" }));
    return;
  }
  const dataUrl = payload.dataUrl;
  if (!dataUrl || !dataUrl.startsWith("data:image/")) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Need a data URL image (PNG/JPEG/WebP)" }));
    return;
  }
  const t0 = Date.now();
  try {
    const result = await extract({ dataUrl });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ...result, _ms: Date.now() - t0 }));
  } catch (err) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: String(err.message || err) }));
  }
}

const server = createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/api/extract") return handle(req, res);
  if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
    const html = await readFile(join(__dirname, "index.html"), "utf8");
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(html);
    return;
  }
  res.writeHead(404);
  res.end("Not found");
});

server.listen(PORT, () => {
  console.log(`Receipt running at http://localhost:${PORT}`);
});
