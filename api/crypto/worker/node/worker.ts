import type { CryptoRPCRequest } from "../messages.ts";
import { processRequest } from "../processor.ts";
import type { RPCMessage } from "../rpc.ts";
import { parentPort } from "node:worker_threads";

if (parentPort === null) throw new Error("parentPort was unexpectedly null");
const port = parentPort;

port.on("message", (msg: RPCMessage<CryptoRPCRequest>) => {
  const { message, requestId } = msg;
  const response = processRequest(message);
  port.postMessage({ requestId, message: response });
});
