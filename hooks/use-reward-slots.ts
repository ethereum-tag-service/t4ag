"use client";

import { DEPLOYMENT_ENV } from "@/lib/config";
import { ETSTokenABI } from "@/lib/vendor/contracts/abis";
import { getContractAddresses } from "@/lib/vendor/contracts/deployments";
import { keccak256, stringToBytes, zeroAddress } from "viem";
import { useReadContract } from "wagmi";

/**
 * Role keys matching ETSToken.sol constants:
 *   bytes32 public constant REWARD_ROLE_CREATOR  = keccak256("CREATOR");
 *   bytes32 public constant REWARD_ROLE_MINTER   = keccak256("MINTER");
 *   bytes32 public constant REWARD_ROLE_CHANNEL  = keccak256("CHANNEL");
 *   bytes32 public constant REWARD_ROLE_PROTOCOL = keccak256("PROTOCOL");
 */
const ROLE_CREATOR = keccak256(stringToBytes("CREATOR")).toLowerCase();
const ROLE_MINTER = keccak256(stringToBytes("MINTER")).toLowerCase();
const ROLE_CHANNEL = keccak256(stringToBytes("CHANNEL")).toLowerCase();
const ROLE_PROTOCOL = keccak256(stringToBytes("PROTOCOL")).toLowerCase();

/** Basis points split across the four ETS reward roles. Each in 0-10000; total should sum to 10000 (100%). */
export type RewardSplit = {
  creator: number;
  minter: number;
  channel: number;
  protocol: number;
};

type RewardSlotStruct = { role: `0x${string}`; bps: number };

/**
 * Read the live reward slot configuration from ETSToken.getRewardSlots().
 *
 * This is a global admin-settable config; every new TAG coin minted inherits
 * the current values and bakes them into its Clanker locker permanently.
 *
 * Caveat: this reflects the CURRENT config, not what was baked into older pools
 * if the admin has changed setRewardSlots() since those mints. For MVP display
 * this is acceptable; a per-pool historic BPS surface would require subgraph work.
 */
export function useRewardSlots() {
  let deployment: ReturnType<typeof getContractAddresses> | null = null;
  try {
    deployment = getContractAddresses(DEPLOYMENT_ENV);
  } catch (err) {
    console.error("[t4ag] Failed to load contract addresses for", DEPLOYMENT_ENV, err);
  }

  const tokenAddress = (deployment?.token ?? zeroAddress) as `0x${string}`;
  const hasToken = tokenAddress !== zeroAddress;

  const { data, isLoading, error } = useReadContract({
    abi: ETSTokenABI,
    address: tokenAddress,
    functionName: "getRewardSlots",
    query: { enabled: hasToken },
  });

  const split: RewardSplit | null = (() => {
    if (!data || !Array.isArray(data)) return null;
    const result: RewardSplit = { creator: 0, minter: 0, channel: 0, protocol: 0 };
    for (const raw of data as RewardSlotStruct[]) {
      const role = raw.role.toLowerCase();
      const bps = Number(raw.bps);
      if (role === ROLE_CREATOR) result.creator = bps;
      else if (role === ROLE_MINTER) result.minter = bps;
      else if (role === ROLE_CHANNEL) result.channel = bps;
      else if (role === ROLE_PROTOCOL) result.protocol = bps;
    }
    return result;
  })();

  return { split, isLoading, error };
}

/** Format basis points (0-10000) as a percentage string with up to 2 decimal places. */
export function formatBpsAsPercent(bps: number): string {
  const pct = bps / 100;
  if (pct === 0) return "0%";
  if (Number.isInteger(pct)) return `${pct}%`;
  return `${pct.toFixed(2).replace(/\.?0+$/, "")}%`;
}

/**
 * Clanker's base trading fee rate on every swap (configured in ETSToken as CLANKER_BASE_FEE = 10000,
 * which is 1% in Uniswap V4 fee units). The fee can rise dynamically up to 5% during volatility,
 * but 1% is the typical steady-state value for user-facing examples.
 */
export const EXAMPLE_FEE_RATE = 0.01;

/**
 * For a hypothetical swap of `volumeEth` ETH with the given fee rate, returns the ETH amount that
 * would be distributed to each role under the current reward split. Used by mint page + tag detail
 * to show concrete earnings-per-swap rather than abstract percent-of-percent math.
 */
export function computeFeeExample(
  split: RewardSplit,
  volumeEth = 1,
  feeRate = EXAMPLE_FEE_RATE,
): { creator: number; minter: number; channel: number; protocol: number; total: number } {
  const totalFee = volumeEth * feeRate;
  return {
    creator: totalFee * (split.creator / 10000),
    minter: totalFee * (split.minter / 10000),
    channel: totalFee * (split.channel / 10000),
    protocol: totalFee * (split.protocol / 10000),
    total: totalFee,
  };
}

/** Format a small ETH amount for display. Drops trailing zeros; clamps very small values. */
export function formatExampleEth(value: number): string {
  if (value === 0) return "0";
  if (value < 0.0001) return "<0.0001";
  return Number.parseFloat(value.toFixed(6)).toString();
}
