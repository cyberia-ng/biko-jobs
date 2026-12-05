import type { Bytes } from "@biko-jobs/api-client";

export type RPCMessage<T> = { requestId: string; message: T };
export type ServerMessage =
  | { type: "ping" }
  | { type: "scrypt"; password: string; salt: Bytes; hardness: number };
export type ClientMessage = { type: "pong" } | { type: "scrypt"; derived: Bytes };
