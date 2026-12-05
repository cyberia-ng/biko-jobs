export type RPCMessage<T> = { requestId: string; message: T };
export type ServerMessage = { type: "ping" };
export type ClientMessage = { type: "pong" };
