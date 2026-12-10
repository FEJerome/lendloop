import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

async function workflow(name: string) {
  const source = await readFile(`automation/workflows/${name}.json`, "utf8");
  return JSON.parse(source) as {
    nodes: Array<{
      id: string;
      parameters: Record<string, unknown>;
    }>;
  };
}

describe("SA-WORKFLOW: deterministic mock-log side effects", () => {
  it("SA-WORKFLOW-01 notification retries overwrite one file per event instead of appending", async () => {
    const data = await workflow("request-notifications");
    const sign = data.nodes.find((node) => node.id === "sign-receipt")!;
    const mock = data.nodes.find((node) => node.id === "mock-log")!;
    expect(sign.parameters.jsCode).toContain("/automation-log/notify-${$json.eventId}.log");
    expect(sign.parameters.jsCode).toContain("logFile,");
    expect(mock.parameters.fileName).toBe("={{ $json.logFile }}");
    expect(mock.parameters.options).not.toHaveProperty("append", true);
  });

  it("SA-WORKFLOW-02 overdue retries overwrite one file per loan and UTC date", async () => {
    const data = await workflow("overdue-reminders");
    const sign = data.nodes.find((node) => node.id === "sign-reminder-receipt")!;
    const mock = data.nodes.find((node) => node.id === "mock-reminder-log")!;
    expect(sign.parameters.jsCode).toContain(
      "/automation-log/reminder-${$json.loanId}-${$json.utcDate}.log",
    );
    expect(sign.parameters.jsCode).toContain("logFile,");
    expect(mock.parameters.fileName).toBe("={{ $json.logFile }}");
    expect(mock.parameters.options).not.toHaveProperty("append", true);
  });
});
