/**
 * Shared plumbing for the /api/automation/* route handlers: create the
 * service-role client ONLY after HMAC verification, and map backend
 * failures onto the uniform response semantics.
 *
 * - AutomationConfigError  -> 500 automation-backend-misconfigured (loud)
 * - UnknownLoanError       -> 400 unknown-loan (deterministic; n8n must not retry)
 * - AutomationRpcError     -> 500 automation-rpc-failed
 * - anything else          -> 500 automation-internal-error
 */

import {
  AutomationConfigError,
  AutomationRpcError,
  UnknownLoanError,
  createAutomationServiceClient,
  type AutomationServiceClient,
} from "./serviceClient";
import { jsonResponse } from "./verifyRequest";

export function createVerifiedServiceClient():
  | { client: AutomationServiceClient; response?: never }
  | { client?: never; response: Response } {
  try {
    return { client: createAutomationServiceClient() };
  } catch (error) {
    if (error instanceof AutomationConfigError) {
      console.error(`automation backend rejected: ${error.message}`);
      return { response: jsonResponse(500, { error: "automation-backend-misconfigured" }) };
    }
    throw error;
  }
}

export function automationErrorResponse(error: unknown, context: string): Response {
  if (error instanceof UnknownLoanError) {
    console.warn(`automation ${context} rejected: unknown loan`);
    return jsonResponse(400, { error: "unknown-loan" });
  }
  if (error instanceof AutomationRpcError) {
    console.error(`automation ${context} failed: ${error.message}`);
    return jsonResponse(500, { error: "automation-rpc-failed" });
  }
  console.error(
    `automation ${context} failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  return jsonResponse(500, { error: "automation-internal-error" });
}
