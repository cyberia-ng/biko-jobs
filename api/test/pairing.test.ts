import "temporal-polyfill/global";
import { createApp } from "@biko-jobs/api/app.ts";
import type { Server } from "node:http";
import { ClientChannel, ServerChannel } from "@biko-jobs/api-client/pairing.ts";
import { afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { AuthToken } from "@biko-jobs/api-client";
import { mpEncoder } from "@biko-jobs/api-client/messagepack.ts";
import * as schemas from "@biko-jobs/api-client/schemas.ts";
import { CryptoContext } from "@biko-jobs/api-client/crypto/context.ts";

describe("pairing", () => {
  let listener: Server;
  let port: number;
  let serverChannel: ServerChannel;
  let clientChannel: ClientChannel;
  let cryptoContext: CryptoContext;

  beforeAll(async () => {
    cryptoContext = await CryptoContext.node();
  });

  beforeEach(async () => {
    const app = await createApp();
    port = Math.round(Math.random() * (65535 - 1024) + 1024);
    listener = await new Promise((res) => {
      const server = app.listen(port, () => res(server));
    });
  });

  afterEach(async () => {
    serverChannel.close();
    clientChannel.close();
    await new Promise<void>((res) => listener.close(() => res()));
    listener.closeAllConnections();
  });

  test("it works", async () => {
    const authToken = AuthToken.import(
      mpEncoder.encode({
        masterKeyId: crypto.randomUUID(),
        authorization: {
          expiry: new Date().toISOString(),
          permissions: new Set([]),
        },
        signature: new Uint8Array([42]),
      } satisfies schemas.AuthToken),
    );
    const approve = async (receivedClientFingerprint: string): Promise<AuthToken | "rejected"> => {
      if (clientChannel.fingerprint === receivedClientFingerprint) {
        return authToken;
      } else {
        return "rejected" as const;
      }
    };
    let sharingError: unknown = undefined;
    serverChannel = await ServerChannel.open({
      cryptoContext,
      baseUrl: `http://localhost:${port}`,
      channelId: "some request",
      approve,
      onError: (error) => {
        sharingError = error;
      },
    });

    let receivingError: unknown = undefined;
    clientChannel = await ClientChannel.open({
      cryptoContext,
      baseUrl: `http://localhost:${port}`,
      channelId: "some request",
      onError: (error) => {
        receivingError = error;
      },
    });
    const receiveResult = await clientChannel.pair();
    expect(sharingError).toBe(undefined);
    expect(receivingError).toBe(undefined);
    expect(receiveResult.type).not.toStrictEqual("rejected");
    expect(
      (receiveResult as Extract<typeof receiveResult, { type: "accepted" }>).authToken,
    ).toStrictEqual(authToken);
  });

  test("it handles rejection", async () => {
    serverChannel = await ServerChannel.open({
      cryptoContext,
      baseUrl: `http://localhost:${port}`,
      channelId: "some request",
      approve: () => Promise.resolve("rejected"),
      onError: () => {},
    });
    clientChannel = await ClientChannel.open({
      cryptoContext,
      baseUrl: `http://localhost:${port}`,
      channelId: "some request",
      onError: () => {},
    });
    const receiveResult = await clientChannel.pair();
    expect(receiveResult.type).toBe("rejected");
  });
});
