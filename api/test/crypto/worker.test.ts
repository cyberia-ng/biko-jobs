import { CryptoWorkerManager } from "@biko-jobs/api-client/crypto/manager.ts";
import { describe, expect, test } from "vitest";

describe("crypto worker", () => {
  test("ping", async () => {
    const manager = new CryptoWorkerManager({ onError: console.error });
    await expect(manager.ping()).resolves.not.toThrow();
  });
});
