# 1-Minute Screen Recording — Shot List & Voiceover

Goal: prove the MVP **works end to end** in 60 seconds. No slides. Show the product
running. Speak in plain language. Record at 1280×720+, browser zoomed so text is legible.

**Before you hit record:** backend running, frontend at `localhost:3000`, `ANTHROPIC_API_KEY`
set (so answers are real, not "offline mode"), MetaMask/Core on Fuji with test USDC,
wallet already connected once so the popup is fast.

| Time | On screen | Say (voiceover) |
|------|-----------|-----------------|
| 0:00–0:06 | Login screen → click **Kyle · member** | "This is Kuzana Brain. A new team member can ask the company anything — let me log in as one." |
| 0:06–0:18 | Type *"What is the refund policy?"* → answer streams in with a citation chip | "It answers in plain language, streamed live, and every answer is **cited** — here, the refund policy section of our FAQ." |
| 0:18–0:30 | Ask *"Why is the cohort kickoff being delayed?"* → masked answer + "talk to Kyle, Felicity" | "This came up in a private WhatsApp chat. The Brain **won't leak** the conversation — instead it tells me who to talk to. That's our privacy guardrail." |
| 0:30–0:38 | Ask *"What's the weather in Tokyo?"* → "not in the knowledge base" | "And if it doesn't know, it **says so** instead of making something up." |
| 0:38–0:46 | Keep asking until credits = 0 → blocked message | "Usage is metered in credits. When you run out…" |
| 0:46–0:57 | Click **Pay 1 USDC** → wallet confirm → credits jump up → ask again | "…you top up with **USDC on Avalanche**. On-chain payment, verified, credits added — and I'm asking again." |
| 0:57–1:00 | (Optional) switch to **Ceez · admin** showing governance + usage | "Admins govern the knowledge base and see usage. That's Kuzana Brain." |

## Tips
- Pre-type the questions in a notes file and paste them — saves seconds.
- If the wallet popup is slow, do the top-up once as a rehearsal so MetaMask caches.
- Keep the cursor moving deliberately; pause ~1s on each citation chip so it's readable.
- If you must cut something for time, drop the admin shot (0:57) first.
