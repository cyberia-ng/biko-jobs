import type { RPCMessage } from "../rpc.ts";
import { processRequest } from "../processor.ts";
import type { CryptoRPCRequest } from "../messages.ts";

self.onmessage = (evt: MessageEvent<RPCMessage<CryptoRPCRequest>>) => {
  const { message, requestId } = evt.data;
  const response = processRequest(message);
  self.postMessage({ requestId, message: response });
};
