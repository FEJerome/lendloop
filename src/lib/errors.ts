export function humanError(cause: unknown, fallback: string): string {
  if (cause && typeof cause === "object" && "data" in cause) {
    const data = cause.data;
    if (typeof data === "string" && data.length > 0) return data;
  }
  return cause instanceof Error && cause.message ? cause.message : fallback;
}
