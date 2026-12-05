import { CryptoWorkerManager } from "@biko-jobs/api-client/crypto/manager.ts";
import { describe, expect, test } from "vitest";

describe("crypto worker", () => {
  test("ping", async () => {
    const manager = new CryptoWorkerManager();
    await expect(manager.ping()).resolves.not.toThrow();
  });
});
