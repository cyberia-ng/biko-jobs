import { initialState, type State } from "../state.ts";
import { effect } from "../effects.ts";
import { isLoginAction, loginReducer, subscribeToEvents } from "./login.ts";
import { isServiceAction, serviceReducer } from "./service.ts";
import type { Action } from "../action.ts";
import { create } from "mutative";
import { isPairingAction, pairingReducer } from "./pairing.ts";

export function reducer(state: State, action: Action): State {
  if (isLoginAction(action)) {
    return loginReducer(state, action);
  }
  if (isServiceAction(action)) {
    return serviceReducer(state, action);
  }
  if (isPairingAction(action)) {
    return pairingReducer(state, action);
  }
  return create(state, (draft) => {
    switch (action.type) {
      case "refresh":
        draft.serviceState = initialState.serviceState;
        if (
          draft.loginState.login.type === "master key" &&
          state.loginState.login.type === "master key"
        ) {
          draft.outbox.push(
            effect({
              type: "service/fetch events by master key",
              masterKey: state.loginState.login.masterKey,
              authToken: state.loginState.login.cachedAuthToken,
              after: ({ streams, events }) => [
                ...streams.map((stream): Action => ({ type: "service/add stream", stream })),
                ...events.map((event): Action => ({
                  type: "service/reduce incoming stream event",
                  event,
                })),
              ],
            }),
          );
        } else if (
          draft.loginState.login.type === "ephemeral" &&
          state.loginState.login.type === "ephemeral"
        ) {
          draft.serviceState.streams = state.serviceState.streams;
          draft.outbox.push(
            effect({
              type: "service/fetch events by known streams",
              streams: Array.from(state.serviceState.streams.values()),
              authToken: state.loginState.login.authToken,
              after: (events) =>
                events.map((event): Action => ({
                  type: "service/reduce incoming stream event",
                  event,
                })),
            }),
          );
        }
        draft.outbox.push(effect(subscribeToEvents(draft.loginState.eventStreamUnsubscribe)));
        break;
      case "outbox/effect processed":
        draft.outbox = draft.outbox.filter(({ key }) => key !== action.key);
        break;
      case "photo/process photo": {
        draft.outbox.push(
          effect({
            type: "photos/process photo",
            streamName: action.streamName,
            fullSizeUUID: action.fullSizeUUID,
            thumbnailUUID: action.thumbnailUUID,
            blob: action.blob,
            after: ({ streamName, fullSize, thumbnail }) => [
              { type: "service/receive processed photo", streamName, fullSize, thumbnail },
            ],
          }),
        );
        break;
      }
      case "error/effect error":
        draft.errors.push({
          type: "effect error",
          key: action.key,
          timestamp: action.timestamp,
          effect: action.effect,
          error: action.error,
        });
        break;
      case "error/event stream error":
        draft.errors.push({
          type: "event stream error",
          key: action.key,
          timestamp: action.timestamp,
          error: action.error,
        });
        break;
      case "error/pairing channel error":
        draft.errors.push({
          type: "pairing channel error",
          key: action.key,
          timestamp: action.timestamp,
          error: action.error,
        });
        break;
      case "error/event stream unexpectedly closed":
        draft.errors.push({
          type: "event stream unexpectedly closed",
          key: action.key,
          timestamp: action.timestamp,
        });
        break;
      case "error/dismiss error":
        draft.errors = draft.errors.filter((e) => e.key !== action.key);
        break;
      default:
        action satisfies never;
    }
  });
}
