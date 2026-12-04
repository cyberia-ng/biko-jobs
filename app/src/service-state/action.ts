import type { Effect } from "./effects.ts";
import type { StreamAction } from "./persistent/action.ts";
import type { LoginAction } from "./reducer/login.ts";
import type { PairingAction } from "./reducer/pairing.ts";
import type { ServiceAction } from "./reducer/service.ts";
import type { BlobUUID, Error, EventUUID, StreamName } from "./state.ts";

export type Action =
  | OutboxProcessed
  | LoginAction
  | RefreshAction
  | ServiceAction
  | PhotoAction
  | PairingAction
  | ErrorAction;
type OutboxProcessed = { type: "outbox/effect processed"; key: string };
type RefreshAction = { type: "refresh" };
export type WrappedStreamAction = {
  action: StreamAction;
  streamName: StreamName;
  eventUUID: EventUUID;
};
type PhotoAction = {
  type: "photo/process photo";
  streamName: StreamName;
  fullSizeUUID: BlobUUID;
  thumbnailUUID: BlobUUID;
  blob: Blob;
};
type ErrorAction =
  | { type: "error/register"; error: Error }
  | { type: "error/dismiss error"; uuid: string };

export function streamAction(streamName: StreamName, action: StreamAction): ServiceAction {
  return {
    type: "service/dispatch stream action",
    streamName,
    eventUUID: crypto.randomUUID(),
    action,
  };
}

export function effectError(effect: Effect, error: unknown): ErrorAction {
  return {
    type: "error/register",
    error: {
      type: "effect error",
      uuid: crypto.randomUUID(),
      timestamp: Temporal.Now.instant(),
      effect,
      error,
    },
  };
}

export function eventStreamUnexpectedlyClosed(): ErrorAction {
  return {
    type: "error/register",
    error: {
      type: "event stream unexpectedly closed",
      uuid: crypto.randomUUID(),
      timestamp: Temporal.Now.instant(),
    },
  };
}
