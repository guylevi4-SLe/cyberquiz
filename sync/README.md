# CyberQuiz sync

A small Cloudflare Worker that keeps practice progress under a 5-digit code, so a phone and a computer share it.
It stores practice progress only. It has no secrets to configure, and it fits the Workers Free plan.
Its settings are in `wrangler.jsonc` at the top of the repository. Deploy with `npx wrangler deploy`.
