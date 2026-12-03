/** Extract a human-readable error message from wallet/contract errors. */
export function getErrorMessage(error: unknown): string | null {
  if (error && typeof error === "object" && "shortMessage" in error) {
    const shortMessage = (error as { shortMessage?: string }).shortMessage;
    if (shortMessage) return shortMessage;
  }
  if (error instanceof Error) return error.message;
  return null;
}
