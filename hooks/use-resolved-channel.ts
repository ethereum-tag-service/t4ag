"use client";

import { CHANNEL_NAME, DEPLOYMENT_ENV } from "@/lib/config";
import { ETSAccessControlsABI } from "@/lib/vendor/contracts/abis";
import { getContractAddresses } from "@/lib/vendor/contracts/deployments";
import { zeroAddress } from "viem";
import { useReadContract } from "wagmi";

export function useResolvedChannel() {
  let deployment: ReturnType<typeof getContractAddresses> | null = null;
  try {
    deployment = getContractAddresses(DEPLOYMENT_ENV);
  } catch (err) {
    console.error("[t4ag] Failed to load contract addresses for", DEPLOYMENT_ENV, err);
  }

  const hasAccessControls = Boolean(deployment?.accessControls);
  const accessControlsAddress = (deployment?.accessControls ?? zeroAddress) as `0x${string}`;

  const { data: channelAddress, isLoading } = useReadContract({
    abi: ETSAccessControlsABI,
    address: accessControlsAddress,
    functionName: "getChannelAddressFromName",
    args: [CHANNEL_NAME],
    query: { enabled: hasAccessControls },
  });

  const resolvedChannel = (channelAddress as `0x${string}` | undefined) ?? undefined;
  const isConfigMissing = !deployment;

  return { resolvedChannel, isLoading, isConfigMissing };
}
