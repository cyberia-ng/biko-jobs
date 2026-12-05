import type {
  ClientMessage,
  RPCMessage,
  ServerMessage,
} from "@biko-jobs/api-client/crypto/rpc-types.ts";
import { scrypt } from "@noble/hashes/scrypt";

self.onmessage = (evt: MessageEvent<RPCMessage<ServerMessage>>) => {
  const { message, requestId } = evt.data;
  const response = request(message);
  self.postMessage({ requestId, message: response });
};

function request(msg: ServerMessage): ClientMessage {
  switch (msg.type) {
    case "ping":
      return { type: "pong" };
    case "scrypt": {
      const derived = new Uint8Array(
        scrypt(msg.password, msg.salt, { N: 2 ** msg.hardness, r: 8, p: 1 }),
      );
      return { type: "scrypt", derived };
    }
  }
}
