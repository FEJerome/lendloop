export const RETURN_REQUESTED_MESSAGE = "Return requested. The lender can now confirm receipt.";

export function loanCompletionMessage(
  action: "cancel" | "return",
  availabilityRestored: boolean | null,
): string {
  if (action === "cancel" && availabilityRestored === null) {
    return "Request cancelled. Listing availability was unchanged.";
  }

  const result = action === "cancel" ? "Loan cancelled." : "Return confirmed.";
  return availabilityRestored
    ? `${result} This tool is available on the public shelf again.`
    : `${result} The listing was not returned to the public shelf.`;
}
