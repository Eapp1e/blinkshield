import {
  AccountState,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  getDefaultAccountState,
  getMintCloseAuthority,
  getNonTransferable,
  getPermanentDelegate,
  getTransferFeeConfig,
  getTransferHook,
  unpackMint,
} from '@solana/spl-token';
import { Connection, PublicKey } from '@solana/web3.js';
import type { EndpointTrace, SolanaTokenSecurity, Token2022Extensions, TokenHolderInfo } from './types.js';

/** Well-known regulated stablecoin mints whose mint/freeze authority is an expected issuer control. */
const REGULATED_ISSUER_MINTS: Record<string, string> = {
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'Circle (USDC Regulated Issuer)',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'Tether (USDT Regulated Issuer)',
  '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo': 'Paxos / PayPal (PYUSD Regulated Issuer)',
};

export const WSOL_MINT = 'So11111111111111111111111111111111111111112';

function emptyExtensions(): Token2022Extensions {
  return {
    permanentDelegate: null,
    transferFeeBps: null,
    maxTransferFee: null,
    transferHookProgram: null,
    mintCloseAuthority: null,
    defaultAccountStateFrozen: false,
    nonTransferable: false,
  };
}

/**
 * Parses raw SPL or Token-2022 Mint account data directly without mocking.
 */
export function parseMintSecurityFromBuffer(
  mintAddress: string,
  ownerProgram: PublicKey,
  data: Buffer,
  largestAccounts: Array<{ address: string; rawAmount: string }> = [],
): SolanaTokenSecurity {
  const isToken2022 = ownerProgram.equals(TOKEN_2022_PROGRAM_ID);
  const mintInfo = unpackMint(new PublicKey(mintAddress), {
    data,
    executable: false,
    lamports: 0,
    owner: ownerProgram,
  }, ownerProgram);

  const extensions = emptyExtensions();
  if (isToken2022) {
    const permDel = getPermanentDelegate(mintInfo);
    if (permDel?.delegate) {
      extensions.permanentDelegate = permDel.delegate.toBase58();
    }

    const feeCfg = getTransferFeeConfig(mintInfo);
    if (feeCfg) {
      const activeFee = feeCfg.newerTransferFee.transferFeeBasisPoints;
      extensions.transferFeeBps = activeFee;
      extensions.maxTransferFee = feeCfg.newerTransferFee.maximumFee.toString();
    }

    const hook = getTransferHook(mintInfo);
    if (hook?.programId && !hook.programId.equals(PublicKey.default)) {
      extensions.transferHookProgram = hook.programId.toBase58();
    }

    const closeAuth = getMintCloseAuthority(mintInfo);
    if (closeAuth?.closeAuthority) {
      extensions.mintCloseAuthority = closeAuth.closeAuthority.toBase58();
    }

    const defState = getDefaultAccountState(mintInfo);
    if (defState && defState.state === AccountState.Frozen) {
      extensions.defaultAccountStateFrozen = true;
    }

    const nonTransferable = getNonTransferable(mintInfo);
    if (nonTransferable) {
      extensions.nonTransferable = true;
    }
  }

  const rawSupply = mintInfo.supply;
  const divisor = 10 ** mintInfo.decimals;
  const uiSupply = divisor > 0 ? Number(rawSupply) / divisor : Number(rawSupply);

  const topHolders: TokenHolderInfo[] = largestAccounts
    .map((acc) => {
      const raw = BigInt(acc.rawAmount);
      const uiAmount = divisor > 0 ? Number(raw) / divisor : Number(raw);
      const pctOfSupply =
        rawSupply > 0n ? Number(((Number(raw) / Number(rawSupply)) * 100).toFixed(2)) : 0;
      return {
        address: acc.address,
        uiAmount,
        pctOfSupply,
      };
    })
    .slice(0, 10);

  const top1HolderPct = topHolders[0]?.pctOfSupply ?? 0;
  const top10HoldersPct = Number(
    Math.min(
      100,
      topHolders.reduce((sum, h) => sum + h.pctOfSupply, 0),
    ).toFixed(2),
  );

  return {
    mint: mintAddress,
    programId: ownerProgram.toBase58(),
    isToken2022,
    decimals: mintInfo.decimals,
    rawSupply: rawSupply.toString(),
    uiSupply,
    mintAuthority: mintInfo.mintAuthority ? mintInfo.mintAuthority.toBase58() : null,
    freezeAuthority: mintInfo.freezeAuthority ? mintInfo.freezeAuthority.toBase58() : null,
    knownRegulatedIssuer: REGULATED_ISSUER_MINTS[mintAddress] ?? null,
    extensions,
    topHolders,
    top1HolderPct,
    top10HoldersPct,
  };
}

export class SolanaInspector {
  private readonly rpcUrls: string[];

  constructor(rpcUrl?: string) {
    const defaults = [
      'https://solana-rpc.publicnode.com',
      'https://api.mainnet-beta.solana.com',
    ];
    this.rpcUrls = rpcUrl
      ? [rpcUrl, ...defaults.filter((u) => u !== rpcUrl)]
      : defaults;
  }

  getConnection(): Connection {
    return new Connection(this.rpcUrls[0], 'confirmed');
  }

  async inspectMint(mintAddress: string, traces: EndpointTrace[]): Promise<SolanaTokenSecurity> {
    const start = Date.now();
    const pubkey = new PublicKey(mintAddress);
    let lastError: unknown = null;

    for (const url of this.rpcUrls) {
      const conn = new Connection(url, 'confirmed');
      try {
        const accountInfo = await conn.getAccountInfo(pubkey);
        let largestRes =
          mintAddress === WSOL_MINT
            ? null // Native wrapped SOL largest-accounts RPC is intentionally disabled on public RPCs
            : await conn.getTokenLargestAccounts(pubkey).catch(() => null);

        // Some public RPCs (like publicnode) block getTokenLargestAccounts while allowing getAccountInfo;
        // try remaining RPC URLs once before leaving topHolders empty.
        if (!largestRes && mintAddress !== WSOL_MINT) {
          for (const altUrl of this.rpcUrls) {
            if (altUrl === url) continue;
            const altConn = new Connection(altUrl, 'confirmed');
            largestRes = await altConn.getTokenLargestAccounts(pubkey).catch(() => null);
            if (largestRes) break;
          }
        }

        if (!accountInfo) {
          traces.push({
            source: 'solana-rpc',
            endpoint: `getAccountInfo (${new URL(url).hostname})`,
            cached: false,
            ok: false,
            latencyMs: Date.now() - start,
            note: 'Mint account not found on Solana',
          });
          throw new Error(`Mint account ${mintAddress} not found on Solana RPC`);
        }

        const isKnownTokenProgram =
          accountInfo.owner.equals(TOKEN_PROGRAM_ID) ||
          accountInfo.owner.equals(TOKEN_2022_PROGRAM_ID);
        if (!isKnownTokenProgram) {
          throw new Error(
            `Address ${mintAddress} is owned by ${accountInfo.owner.toBase58()}, not an SPL/Token-2022 mint`,
          );
        }

        const largestAccounts = (largestRes?.value ?? []).slice(0, 10).map((item) => ({
          address: item.address.toBase58(),
          rawAmount: item.amount,
        }));

        const parsed = parseMintSecurityFromBuffer(
          mintAddress,
          accountInfo.owner,
          Buffer.from(accountInfo.data),
          largestAccounts,
        );

        traces.push({
          source: 'solana-rpc',
          endpoint: `getAccountInfo + getTokenLargestAccounts (${new URL(url).hostname})`,
          cached: false,
          ok: true,
          latencyMs: Date.now() - start,
        });

        return parsed;
      } catch (err) {
        lastError = err;
        // Do not retry non-RPC validation errors (missing mint or wrong owner)
        if (
          err instanceof Error &&
          (err.message.includes('not found on Solana') ||
            err.message.includes('not an SPL/Token-2022 mint'))
        ) {
          throw err;
        }
      }
    }

    traces.push({
      source: 'solana-rpc',
      endpoint: 'getAccountInfo',
      cached: false,
      ok: false,
      latencyMs: Date.now() - start,
      note: lastError instanceof Error ? lastError.message : 'All Solana RPC endpoints failed',
    });
    throw lastError instanceof Error ? lastError : new Error('All Solana RPC endpoints failed');
  }
}
