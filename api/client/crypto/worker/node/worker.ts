import type { CryptoRPCRequest } from "@biko-jobs/api-client/crypto/worker/messages.ts";
import { processRequest } from "@biko-jobs/api-client/crypto/worker/processor.ts";
import type { RPCMessage } from "@biko-jobs/api-client/crypto/worker/rpc.ts";
import { parentPort } from "node:worker_threads";

if (parentPort === null) throw new Error("parentPort was unexpectedly null");
const port = parentPort;

port.on("message", (msg: RPCMessage<CryptoRPCRequest>) => {
  const { message, requestId } = msg;
  const response = processRequest(message);
  port.postMessage({ requestId, message: response });
});
