import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createApp } from './app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const port = Number(process.env.PORT ?? 4020);
const app = createApp({
  coingeckoApiKey: process.env.COINGECKO_API_KEY,
  coingeckoPlan: (process.env.COINGECKO_PLAN as 'auto' | 'pro' | 'demo' | 'keyless') ?? 'auto',
  solanaRpcUrl: process.env.SOLANA_RPC_URL,
  solanaDevnetRpcUrl: process.env.SOLANA_DEVNET_RPC_URL,
  jupiterApiBase: process.env.JUPITER_API_BASE,
  publicBaseUrl: process.env.PUBLIC_BASE_URL ?? process.env.RENDER_EXTERNAL_URL ?? `http://localhost:${port}`,
  openaiApiKey: process.env.OPENAI_API_KEY,
  openaiBaseUrl: process.env.OPENAI_BASE_URL,
  openaiModel: process.env.OPENAI_MODEL,
});

app.listen(port, () => {
  console.log(`BlinkShield API + Solana Blinks server listening on http://localhost:${port}`);
});
