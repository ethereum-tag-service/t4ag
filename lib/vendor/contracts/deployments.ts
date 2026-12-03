/**
 * Vendored from https://github.com/ethereum-tag-service/ets
 *   source: packages/contracts/src/deployments.ts
 *   commit: 286be695f2866fb59feb3b0e9156c0a1f0b5e1f4
 * Changes: trimmed to the `baseSepolia` deployment, the `ContractAddresses`
 * and `NetworkDeployment` types, and `getContractAddresses`. Removed the
 * `staging` alias, the Channel API settlement constants, `getDeployment`,
 * `getContractAddress`, `getChannelApiSettlementConfig` and the ANVIL_TARGET
 * `forkBaseSepolia` redirect (`getContractAddresses` is a plain lookup here).
 * Object keys unquoted to match the repo formatter. Addresses unchanged.
 */

// - baseSepolia: Base Sepolia testnet (chainId 84532)

export interface ContractAddresses {
  accessControls?: string;
  token?: string;
  target?: string;
  core?: string;
  channelFactory?: string;
  channelApiPolicy?: string;
  channelApiSettlementRouter?: string;
}

export interface NetworkDeployment {
  chainId: number;
  name: string;
  contracts: ContractAddresses;
}

export const deployments: Record<string, NetworkDeployment> = {
  baseSepolia: {
    chainId: 84532,
    name: "baseSepolia",
    contracts: {
      accessControls: "0x26F4B4767e924DA5C799AFBC3745391E49634e9E",
      target: "0x0F49a17A4efaDb827D31F6E6C6c6B6c9C6c537BE",
      token: "0x77616c90aC24Ef6177539d00A8169D596793F6eD",
      core: "0x9200b9bf715892aD2761D7E932b29E6f0940b78b",
      channelApiPolicy: "0xAC23A4a7340cEe9e30E6B05023097B0FFEbCaAe9",
      channelFactory: "0x9E4eD13E31CDBF45886Ec52308aA013367ba34B6",
      channelApiSettlementRouter: "0x2BaEA32C90F53Bc4d71C481B5347ea5934ABf2EE",
    },
  },
};

/**
 * Get all contract addresses for an environment.
 */
export function getContractAddresses(environmentName: string): ContractAddresses | undefined {
  return deployments[environmentName]?.contracts;
}
