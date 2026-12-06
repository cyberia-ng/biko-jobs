import type { RPCMessage } from "@biko-jobs/api-client/crypto/worker/rpc.ts";
import { processRequest } from "@biko-jobs/api-client/crypto/worker/processor.ts";
import type { CryptoRPCRequest } from "@biko-jobs/api-client/crypto/worker/messages.ts";

self.onmessage = (evt: MessageEvent<RPCMessage<CryptoRPCRequest>>) => {
  const { message, requestId } = evt.data;
  const response = processRequest(message);
  self.postMessage({ requestId, message: response });
};
