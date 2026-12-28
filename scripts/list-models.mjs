// Lists the models your Cursor API key can use. Put one `id` in .env as CURSOR_MODEL.
import { Cursor } from "@cursor/sdk";

if (!process.env.CURSOR_API_KEY) {
  console.error("Set CURSOR_API_KEY in .env first.");
  process.exit(1);
}
const models = await Cursor.models.list({ apiKey: process.env.CURSOR_API_KEY });
for (const m of models) console.log(`${m.id.padEnd(32)} ${m.displayName ?? ""}`);
