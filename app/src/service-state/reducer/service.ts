import type { AuthToken, Bytes, Stream, StreamBlob, StreamEvent } from "@biko-jobs/api-client";
import type { AnyVersionStreamAction, StreamAction } from "../persistent/action.ts";
import {
  getAuthToken,
  type BlobUUID,
  type EventUUID,
  type State,
  type StreamName,
} from "../state.ts";
import { effect } from "../effects.ts";
import partition from "lodash/partition.js";
import { reducer as innerPersistentReducer } from "../persistent/reducer.ts";
import { migrateAction } from "../persistent/stream-actions/migrate.ts";
import { create, type DraftedObject } from "mutative";
import type { Action } from "../action.ts";

export type ServiceAction =
  | { type: "service/add stream"; stream: Stream }
  | { type: "service/reduce incoming stream event"; event: StreamEvent }
  | { type: "service/create stream"; name: string }
  | {
      type: "service/dispatch stream action";
      streamName: StreamName;
      eventUUID: EventUUID;
      action: StreamAction;
    }
  | {
      type: "service/receive processed photo";
      streamName: StreamName;
      fullSize: {
        uuid: BlobUUID;
        data: Bytes;
      };
      thumbnail: {
        uuid: BlobUUID;
        data: Bytes;
      };
    };
export function isServiceAction(a: Action): a is ServiceAction {
  return a.type.startsWith("service/");
}

export function serviceReducer(state: State, action: ServiceAction): State {
  return create(state, (draft) => {
    switch (action.type) {
      case "service/add stream": {
        draft.serviceState.streams.set(action.stream.name, action.stream);
        const [availableTasks, remainingPendingTasks] = partition(
          state.serviceState.pendingTasks,
          (e) => draft.serviceState.streams.has(e.streamName),
        );
        draft.serviceState.pendingTasks = remainingPendingTasks;
        let persistentState = state.serviceState.persistent;
        const authToken = getAuthToken(state);
        if (authToken === undefined) break;
        for (const task of availableTasks) {
          const stream = draft.serviceState.streams.get(task.streamName)!;
          switch (task.type) {
            case "stream action": {
              const event: StreamEvent<StreamAction> = {
                uuid: task.uuid,
                stream,
                data: task.data,
              };
              persistentState = innerPersistentReducer(persistentState, event);
              state.outbox.push(
                effect({
                  type: "service/post stream event",
                  event,
                  authToken,
                }),
              );
              break;
            }
            case "blob upload": {
              state.outbox.push(
                effect({
                  type: "service/put blob",
                  blob: { uuid: task.uuid, stream, data: task.data },
                  authToken,
                }),
              );
              break;
            }
            default:
              task satisfies never;
          }
        }
        draft.serviceState.persistent = persistentState;
        break;
      }
      case "service/reduce incoming stream event":
        const migrated = migrateAction(action.event.data as AnyVersionStreamAction);
        let persistentState = state.serviceState.persistent;
        for (const persistentAction of migrated) {
          const typedEvent: StreamEvent<StreamAction> = {
            ...action.event,
            data: persistentAction,
          };
          persistentState = innerPersistentReducer(persistentState, typedEvent);
        }
        draft.serviceState.persistent = persistentState;
        break;
      case "service/dispatch stream action":
        const stream = state.serviceState.streams.get(action.streamName);
        if (stream === undefined) {
          draft.serviceState.pendingTasks.push({
            type: "stream action",
            streamName: action.streamName,
            uuid: action.eventUUID,
            data: action.action,
          });
        } else {
          const authToken = getAuthToken(state);
          if (authToken === undefined) break;
          const event: StreamEvent<StreamAction> = {
            uuid: action.eventUUID,
            stream,
            data: action.action,
          };
          draft.serviceState.persistent = innerPersistentReducer(
            state.serviceState.persistent,
            event,
          );
          draft.outbox.push(
            effect({
              type: "service/post stream event",
              event,
              authToken,
            }),
          );
        }
        break;
      case "service/create stream": {
        const authToken = getAuthToken(state);
        if (authToken === undefined) break;
        if (state.loginState.masterKeys === "not loaded") break;
        draft.outbox.push(
          effect({
            type: "service/create stream",
            name: action.name,
            access: state.loginState.masterKeys.map((mk) => mk.key),
            authToken,
            after: (stream) => [{ type: "service/add stream", stream }],
          }),
        );
        break;
      }
      case "service/receive processed photo": {
        const authToken = getAuthToken(state);
        if (authToken === undefined) break;
        doUploadBlob(
          draft,
          action.streamName,
          action.fullSize.uuid,
          action.fullSize.data,
          authToken,
        );
        doUploadBlob(
          draft,
          action.streamName,
          action.thumbnail.uuid,
          action.thumbnail.data,
          authToken,
        );
        break;
      }
    }
  });
}

function doUploadBlob(
  draft: DraftedObject<State>,
  streamName: StreamName,
  blobUUID: BlobUUID,
  data: Bytes,
  authToken: AuthToken,
): void {
  const stream = draft.serviceState.streams.get(streamName);
  if (stream === undefined) {
    draft.serviceState.pendingTasks.push({
      type: "blob upload",
      streamName,
      uuid: blobUUID,
      data,
    });
  } else {
    const blob: StreamBlob = { stream, uuid: blobUUID, data };
    draft.outbox.push(effect({ type: "service/put blob", blob, authToken }));
  }
}
