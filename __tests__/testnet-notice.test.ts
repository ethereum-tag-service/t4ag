import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TestnetNotice } from "../components/testnet-notice";
import { IS_TESTNET, TESTNET_NOTICE } from "../lib/config";

describe("testnet notice", () => {
  it("is the approved sentence, verbatim", () => {
    expect(TESTNET_NOTICE.join(" ")).toBe("Testnet. Data may be reset at any time and has no financial value.");
  });

  it("is on for Base Sepolia, whose chain is a testnet", () => {
    expect(IS_TESTNET).toBe(true);
  });

  it("renders the sentence with its lead in <strong> on a testnet", () => {
    const html = renderToStaticMarkup(createElement(TestnetNotice));
    expect(html).toMatch(
      /^<p [^>]*><strong [^>]*>Testnet\.<\/strong> Data may be reset at any time and has no financial value\. <a href="https:\/\/ets\.xyz\/faucet" [^>]*>Get Base Sepolia ETH<\/a><\/p>$/,
    );
  });

  it("renders nothing when the chain is not a testnet", () => {
    expect(renderToStaticMarkup(createElement(TestnetNotice, { testnet: false }))).toBe("");
  });
});
