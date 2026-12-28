# Flow Ledger

**A local AI workspace for consultants investigating how a business actually works.**

A workshop owner says quotes go out the day measurements are taken. The office reports three to five days from the first call. Are they timing the same part of the job? Flow Ledger puts both accounts beside the records so a consultant can check the dates, find the delay and decide what to fix first.

Built from Team A1’s **Said & Done**, winner of the Aylon challenge at the STG’26 hackathon in Bragança. Bip Diwakar adapted the team project for local use on a Mac.

## Consultant workspace

This milestone includes local diagnosis, evidence review, version comparison and approval. Chat, publishing, integrations and the launcher are scheduled for the next milestone.

Use Node.js 22.13 or later, PostgreSQL 16 and Ollama with `qwen3-vl:2b-instruct`. No paid account is required.

## Manual setup


For a separate local PostgreSQL database, copy `.env.example` to an ignored `.env`. Set both database URLs to your own local database, generate a random session secret of at least 32 characters and set `LOCAL_DEMO_ENTRY=1` only for an isolated local demo. Start Ollama on port 11434.

```sh
npm ci
npx prisma migrate deploy
npm run seed
npm run dev
```
Open [the demo](http://127.0.0.1:3107/login?demo=1). Use synthetic data only. The demo bypasses sign-in in development and all accounts share the same workspaces. Keep the server on loopback.

## Credits

Originally built by Team A1 for Aylon's STG’26 hackathon challenge in Bragança. Team A1 included Bip Diwakar, Ekaterine Kopaliani, Yanish Shrestha and Ali Zein. The original implementation is team work. This repository groups the release by capability.
