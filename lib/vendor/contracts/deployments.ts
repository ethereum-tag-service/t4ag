/**
 * Vendored from https://github.com/ethereum-tag-service/ets
 *   source: packages/contracts/src/deployments.public.ts (deployment baseSepolia-v2, 2026-12-17)
 *   commit: 5b8fb91a4d62d3946df9e6866904ecbbb3a5fd7b
 * Changes: trimmed to the `baseSepolia` deployment and the `ContractAddresses`
 * and `NetworkDeployment` types; removed the `staging` alias and the generator
 * comment; renamed `publicDeployments` to `deployments`. Added
 * `getContractAddresses`, a plain lookup with the signature of the one in
 * packages/contracts/src/deployments.ts (without its ANVIL_TARGET redirect).
 * Object keys unquoted to match the repo formatter. Addresses unchanged.
 */

// - baseSepolia: Base Sepolia testnet (chainId 84532)

export interface ContractAddresses {
  accessControls?: string;
  token?: string;
  target?: string;
  core?: string;
  channelFactory?: string;
  channelBeacon?: string;
  channelApiPolicy?: string;
  channelApiSettlementRouter?: string;
  quoter?: string;
  signatureVerifier?: string;
  usageVault?: string;
}

export interface NetworkDeployment {
  chainId: number;
  name: string;
  contracts: ContractAddresses;
  /**
   * Every tag coin launcher the deployment record names, by Ignition module ID: the first
   * launcher (ClankerV5Launcher or ClankerV5LauncherLocal) and each replacement candidate
   * (ClankerV5LauncherCandidate_<id>). Absent when the record names none. The active one is
   * ETSToken.tagCoinLauncher(), read from the chain.
   */
  tagCoinLaunchers?: Record<string, string>;
}

export const deployments: Record<string, NetworkDeployment> = {
  baseSepolia: {
    chainId: 84532,
    name: "baseSepolia",
    contracts: {
      accessControls: "0xF331143603Bd1c8D1aefb55C6Bab02e7274BA815",
      target: "0x803a17F8D1b5467C609fDc62d8D90B1C8c042727",
      token: "0x36E4aCD306017406728FE0a8298075e7E7Ce0Db8",
      core: "0xf5F5B9964074Ecab4e5CBbcA6A35f89bda95b6Ac",
      quoter: "0x7d91cAf4b147cA70DA6a88c839011F0AE7Fe7F30",
      signatureVerifier: "0xa01D39A14F4C5db9fafB89EdAfE1d52CFC1A0427",
      channelBeacon: "0x04648c132185A94eEb1f3a700e381B8E14B06337",
      channelApiPolicy: "0x69917Ddfc49C1B0fA7dC8af213AB82bE62c9aB7b",
      channelFactory: "0x4c00Ac8CAF340166f3c68443Df031e666396e7DF",
      channelApiSettlementRouter: "0x143EA89F0495fB33300B86Fde5e1d67637Bf9100",
      usageVault: "0x2Ee155AD30b3Cf29B6777302936a9994f3D4C649",
    },
    tagCoinLaunchers: {
      ClankerV5Launcher: "0xafe5C1Ed207d75179b61284aBa693036749Ce53B",
    },
  },
};

/**
 * Get all contract addresses for an environment.
 */
export function getContractAddresses(environmentName: string): ContractAddresses | undefined {
  return deployments[environmentName]?.contracts;
}
