import type { Effect } from "./effects.ts";
import type { StreamAction } from "./persistent/action.ts";
import type { LoginAction } from "./reducer/login.ts";
import type { PairingAction } from "./reducer/pairing.ts";
import type { ServiceAction } from "./reducer/service.ts";
import type { BlobUUID, EventUUID, StreamName } from "./state.ts";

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
  | {
      type: "error/handle effect error";
      key: string;
      timestamp: Temporal.Instant;
      effect: Effect;
      error: unknown;
    }
  | {
      type: "error/handle event stream error";
      key: string;
      timestamp: Temporal.Instant;
      error: unknown;
    }
  | {
      type: "error/handle pairing channel error";
      key: string;
      timestamp: Temporal.Instant;
      error: unknown;
    }
  | { type: "error/dismiss error"; key: string };

export function streamAction(streamName: StreamName, action: StreamAction): ServiceAction {
  return {
    type: "service/dispatch stream action",
    streamName,
    eventUUID: crypto.randomUUID(),
    action,
  };
}
