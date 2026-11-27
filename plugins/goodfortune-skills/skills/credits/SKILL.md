---
name: credits
description: Check how many Higgsfield and ElevenLabs credits are left, when they expire or reset, and whether unused credits roll over. Use when the user asks about credits, balance, tokens left or expiry on Higgsfield or ElevenLabs.
---

# Credits check: Higgsfield + ElevenLabs

Read-only. Never buy, top up or change a plan. Don't open purchase widgets (`show_plans_and_credits`).

## Steps
1. Higgsfield: call `balance` (Higgsfield connector, tool name ends in `__balance`). It returns credits and plan type.
   Don't page through `transactions` looking for a renewal date: it shows no plan grants and costs about 10k tokens per page.
2. ElevenLabs: call `account_get_usage` (ElevenLabs connector). It returns tier, credits used/limit and the next reset.
   If it errors with "requires additional permissions", say the user must reconnect ElevenLabs in the connector settings with account/usage access, and skip it.
3. Expiry: use the reset or renewal date a tool returned. If none did, ask the user for their plan's renewal day.
4. Answer in a short table: service · plan · credits left · expires/resets (date, ET) · rolls over?

## Rollover rules (official help centers, checked 2026-11-21; re-check if a plan changes)
- **Higgsfield subscription credits:** don't roll over. They reset each billing cycle; unused ones expire at renewal. On cancel they last until the paid period ends.
  Top-up packs and Auto-Refill credits: valid 90 days from purchase. Promo credits: until the expiry shown when given.
  Source: https://higgsfield.ai/creator-hub/help-center/credits/how-credits-work , https://higgsfield.ai/creator-hub/help-center/credits/top-up-credits-expire
- **ElevenLabs paid subscription credits:** roll over while you stay on the same plan, capped at 2 months' extra (balance max = 3x monthly quota).
  Cancel or downgrade: unused paid credits expire at the end of the cycle. Upgrade: they carry over. Free tier: no rollover. Pay-as-you-go credits: expire 12 months after purchase.
  Source: https://elevenlabs.io/docs/help-center/account/general/how-does-credit-rollover-work , https://elevenlabs.io/docs/overview/administration/pay-as-you-go
