# Receipt

> Drop a receipt. Get the JSON.

Vision-LLM extraction of structured expense data from a receipt image. Returns merchant, line items, tax, tip, currency, payment method, category, and a confidence score.

## Run

```powershell
$env:GROQ_API_KEY="…"; npm run dev
# http://localhost:3103
```

Uses Groq vision models in cascade — Llama 4 Scout, then Llama 3.2 90B / 11B vision.
