/** Tag status in the subgraph: REGISTERED (no coin) or TOKENIZED (coin minted). */
export type TagStatus = "REGISTERED" | "TOKENIZED";

/** Tag data returned by list/search queries (lightweight). */
export interface TagSummary {
  id: string;
  machineName: string;
  displayVersion: string;
  coinAddress: string | null;
  status: TagStatus;
  timestamp: string;
  creator: string;
  channel: { id: string; name: string };
  /** Number of tagging records that applied this tag (BigInt as string). */
  tagAppliedInTaggingRecord: string;
}

/** Home "In use, no coin yet" row: a REGISTERED tag plus when it was last used. */
export interface InUseTag extends TagSummary {
  /** Timestamp (unix s) of the most recent tagging record that applied the tag. */
  lastUsedAt: string;
}

/** Home "Recently minted" row. */
export interface MintedTag extends TagSummary {
  mintedAt: string;
  minter: string | null;
}

/** Full tag detail for the /tag/[name] page. */
export interface TagDetail extends TagSummary {
  originalInput: string;
  mintedAt: string;
  minter: string | null;
  mintChannel: { id: string; name: string } | null;
  mintTxHash: string | null;
  /** The venue's reference for the coin: at Clanker v5, the ID of its Uniswap v4 pool. Null while REGISTERED. */
  coinVenueRef: string | null;
  tagRemovedFromTaggingRecord: string;
  /** Trade tax of the coin credited to the ETS platform, in ETH (BigDecimal as string). */
  coinTaxAccruedEth: string;
}

/** Whether a tag is minted (has a coin) or still available to mint. */
export function isTagMinted(tag: { status: TagStatus }): boolean {
  return tag.status === "TOKENIZED";
}
