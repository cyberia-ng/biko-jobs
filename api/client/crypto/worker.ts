import type {
  ClientMessage,
  RPCMessage,
  ServerMessage,
} from "@biko-jobs/api-client/crypto/rpc-types.ts";

self.onmessage = (evt: MessageEvent<RPCMessage<ServerMessage>>) => {
  const { message, requestId: uuid } = evt.data;
  switch (message.type) {
    case "ping":
      self.postMessage({
        requestId: uuid,
        message: { type: "pong" },
      } satisfies RPCMessage<ClientMessage>);
      break;
    default:
      message.type satisfies never;
  }
};
