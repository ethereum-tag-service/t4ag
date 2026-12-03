import { http, createConfig } from "wagmi";
import { coinbaseWallet, injected, metaMask } from "wagmi/connectors";
import { CHAIN, RPC_URL } from "./config";

export const config = createConfig({
  chains: [CHAIN],
  connectors: [injected(), metaMask(), coinbaseWallet({ appName: "t4.ag" })],
  transports: {
    [CHAIN.id]: http(RPC_URL),
  },
});

declare module "wagmi" {
  interface Register {
    config: typeof config;
  }
}
