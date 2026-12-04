import type { AuthToken, MasterKeyPair, MasterKeyPublic } from "@biko-jobs/api-client";
import type { State } from "../state.ts";
import { effect, type Effect } from "../effects.ts";
import { create } from "mutative";
import type { Action } from "../action.ts";

export type LoginAction =
  | {
      type: "login/update master keys list";
      masterKeys: Array<{ key: MasterKeyPublic; savedPassword: string | undefined }>;
    }
  | { type: "login/begin password login flow"; masterKey: MasterKeyPublic; password: string }
  | {
      type: "login/log in with key pair";
      masterKey: MasterKeyPair;
      authToken: AuthToken;
    }
  | { type: "login/refresh auth token" }
  | { type: "login/receive refreshed auth token"; authToken: AuthToken }
  | { type: "login/log in to ephemeral session"; authToken: AuthToken }
  | { type: "login/save event stream unsubscribe hook"; unsubscribe: () => void };
export function isLoginAction(a: Action): a is LoginAction {
  return a.type.startsWith("login/");
}

export function loginReducer(state: State, action: LoginAction): State {
  return create(state, (draft) => {
    switch (action.type) {
      case "login/update master keys list":
        draft.loginState.masterKeys = action.masterKeys;
        break;
      case "login/begin password login flow":
        draft.loginState.login = { type: "loading" };
        draft.outbox.push(
          effect({
            type: "login/perform password login",
            masterKey: action.masterKey,
            password: action.password,
            after: ({ masterKey, authToken }) => [
              {
                type: "login/log in with key pair",
                masterKey,
                authToken,
              },
              { type: "refresh" },
            ],
            onTokenExpire: () => [{ type: "login/refresh auth token" }],
          }),
        );
        break;
      case "login/log in with key pair":
        draft.loginState.login = {
          type: "master key",
          masterKey: action.masterKey,
          cachedAuthToken: action.authToken,
          pairingState: { type: "not pairing" },
        };
        draft.outbox.push(effect({ type: "login/clear ephemeral auth token" }));
        draft.outbox.push(effect(subscribeToEvents(draft.loginState.eventStreamUnsubscribe)));
        break;
      case "login/log in to ephemeral session":
        draft.loginState.login = { type: "ephemeral", authToken: action.authToken };
        draft.outbox.push(
          effect({ type: "login/persist ephemeral auth token", authToken: action.authToken }),
        );
        draft.outbox.push(effect(subscribeToEvents(draft.loginState.eventStreamUnsubscribe)));
        break;
      case "login/refresh auth token":
        if (state.loginState.login.type !== "master key") break;
        draft.outbox.push(
          effect({
            type: "login/refresh auth token",
            masterKey: state.loginState.login.masterKey,
            after: (authToken) => [{ type: "login/receive refreshed auth token", authToken }],
            onExpire: () => [{ type: "login/refresh auth token" }],
          }),
        );
        break;
      case "login/receive refreshed auth token":
        if (draft.loginState.login.type !== "master key") break;
        draft.loginState.login.cachedAuthToken = action.authToken;
        break;
      case "login/save event stream unsubscribe hook":
        draft.loginState.eventStreamUnsubscribe = action.unsubscribe;
        break;
    }
  });
}

export function subscribeToEvents(existingUnsubscribe?: () => void): Effect {
  return {
    type: "login/subscribe to events",
    existingUnsubscribe,
    after: ({ unsubscribe }) => [{ type: "login/save event stream unsubscribe hook", unsubscribe }],
    onEvent: (event) => {
      switch (event.type) {
        case "new stream": {
          return [
            {
              type: "service/add stream",
              stream: event.stream,
            },
          ];
        }
        case "stream event": {
          return [
            {
              type: "service/reduce incoming stream event",
              event: event.event,
            },
          ];
        }
        case "blob":
          // TODO: implement
          return [];
      }
    },
    onError: ({ key, timestamp, error }) => [
      {
        type: "error/register",
        error: {
          type: "event stream error",
          uuid: key,
          timestamp,
          error,
        },
      },
    ],
  };
}
