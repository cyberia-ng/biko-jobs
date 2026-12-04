import type { ClientChannel, ServerChannel } from "@biko-jobs/api-client/pairing.ts";
import type { Action } from "../action.ts";
import type { PairingApprovalCallback, PairingClientFingerprint, State } from "../state.ts";
import { create } from "mutative";
import { effect } from "../effects.ts";
import type { AuthToken } from "@biko-jobs/api-client";
import { basicScreen, initialState as initialNavigationState } from "../../navigation/state.ts";

export type PairingAction = PairingServerAction | PairingClientAction;
export function isPairingAction(a: Action): a is PairingAction {
  return a.type.startsWith("pairing/");
}

export function pairingReducer(state: State, action: PairingAction): State {
  if (isPairingServerAction(action)) return pairingServerReducer(state, action);
  if (isPairingClientAction(action)) return pairingClientReducer(state, action);
  return action satisfies never;
}

type PairingServerAction =
  | { type: "pairing/server/begin pairing"; channelId: string }
  | { type: "pairing/server/channel open"; channel: ServerChannel }
  | {
      type: "pairing/server/pairing request";
      fingerprint: PairingClientFingerprint;
      approvalCallback: PairingApprovalCallback;
    }
  | { type: "pairing/server/approve" }
  | { type: "pairing/server/reject" }
  | { type: "pairing/server/pairing completed" }
  | { type: "pairing/server/pairing canceled" };

function isPairingServerAction(a: PairingAction): a is PairingServerAction {
  return a.type.startsWith("pairing/server/");
}

function pairingServerReducer(state: State, action: PairingServerAction): State {
  return create(state, (draft) => {
    switch (action.type) {
      case "pairing/server/pairing completed": {
        if (draft.loginState.login.type !== "master key") break;
        draft.loginState.login.pairingState = { type: "not pairing" };
        break;
      }
      case "pairing/server/pairing canceled": {
        if (state.loginState.login.type !== "master key") break;
        if (state.loginState.login.pairingState.type === "not pairing") break;
        if (state.loginState.login.pairingState.channel === "loading") break;
        draft.outbox.push(
          effect({
            type: "pairing/server/close channel",
            channel: state.loginState.login.pairingState.channel,
          }),
        );
        break;
      }
      case "pairing/server/begin pairing": {
        if (
          state.loginState.login.type !== "master key" ||
          draft.loginState.login.type !== "master key"
        ) {
          break;
        }
        draft.loginState.login.pairingState = { type: "pairing", channel: "loading" };
        draft.outbox.push(
          effect({
            type: "pairing/server/begin pairing",
            channelId: action.channelId,
            after: (channel) => [{ type: "pairing/server/channel open", channel }],
            onChannelError: ({ key, timestamp, error }) => [
              {
                type: "error/register",
                error: { type: "pairing channel error", uuid: key, timestamp, error },
              },
            ],
            onPairingRequest: ({ fingerprint, approvalCallback }) => [
              { type: "pairing/server/pairing request", fingerprint, approvalCallback },
            ],
          }),
        );
        break;
      }
      case "pairing/server/channel open": {
        if (
          draft.loginState.login.type !== "master key" ||
          draft.loginState.login.pairingState.type !== "pairing"
        ) {
          break;
        }
        draft.loginState.login.pairingState.channel = action.channel;
        break;
      }
      case "pairing/server/pairing request": {
        if (
          draft.loginState.login.type !== "master key" ||
          draft.loginState.login.pairingState.type !== "pairing" ||
          draft.loginState.login.pairingState.channel === "loading"
        ) {
          break;
        }
        draft.loginState.login.pairingState = {
          type: "approving",
          channel: draft.loginState.login.pairingState.channel,
          clientFingerprint: action.fingerprint,
          approvalCallback: action.approvalCallback,
        };
        break;
      }
      case "pairing/server/reject": {
        if (
          draft.loginState.login.type !== "master key" ||
          draft.loginState.login.pairingState.type !== "approving"
        ) {
          break;
        }
        draft.outbox.push(
          effect({
            type: "pairing/server/reject",
            approvalCallback: draft.loginState.login.pairingState.approvalCallback,
            after: () => [{ type: "pairing/server/pairing completed" }],
          }),
        );
        break;
      }
      case "pairing/server/approve": {
        if (
          state.loginState.login.type !== "master key" ||
          state.loginState.login.pairingState.type !== "approving"
        ) {
          break;
        }
        draft.outbox.push(
          effect({
            type: "pairing/server/approve",
            approvalCallback: state.loginState.login.pairingState.approvalCallback,
            masterKey: state.loginState.login.masterKey,
            after: () => [{ type: "pairing/server/pairing completed" }],
          }),
        );
        break;
      }
      default:
        action satisfies never;
    }
  });
}

type PairingClientAction =
  | { type: "pairing/client/begin pairing"; channelId: string }
  | { type: "pairing/client/channel open"; channel: ClientChannel }
  | { type: "pairing/client/accepted"; authToken: AuthToken }
  | { type: "pairing/client/rejected" }
  | { type: "pairing/client/cancel pairing" };

function isPairingClientAction(a: PairingAction): a is PairingClientAction {
  return a.type.startsWith("pairing/client/");
}

function pairingClientReducer(state: State, action: PairingClientAction): State {
  return create(state, (draft) => {
    switch (action.type) {
      case "pairing/client/begin pairing": {
        if (state.loginState.login.type !== "not logged in") break;
        draft.loginState.login = { type: "client pairing", channel: "loading" };
        draft.outbox.push(
          effect({
            type: "pairing/client/request pairing",
            channelId: action.channelId,
            onChannelError: ({ key, timestamp, error }) => [
              {
                type: "error/register",
                error: { type: "pairing channel error", uuid: key, timestamp, error },
              },
            ],
            onReady: (channel) => [{ type: "pairing/client/channel open", channel }],
            onAccepted: (authToken) => [{ type: "pairing/client/accepted", authToken }],
            onRejected: () => [{ type: "pairing/client/rejected" }],
          }),
        );
        break;
      }
      case "pairing/client/channel open": {
        if (draft.loginState.login.type !== "client pairing") break;
        draft.loginState.login.channel = action.channel;
        break;
      }
      case "pairing/client/rejected": {
        draft.loginState.login = { type: "not logged in" };
        draft.outbox.push(effect({ type: "navigate", state: initialNavigationState }));
        break;
      }
      case "pairing/client/accepted": {
        draft.loginState.login = { type: "ephemeral", authToken: action.authToken };
        draft.outbox.push(effect({ type: "navigate", state: basicScreen("new job") }));
        break;
      }
      case "pairing/client/cancel pairing": {
        if (
          state.loginState.login.type !== "client pairing" ||
          state.loginState.login.channel === "loading"
        ) {
          break;
        }
        draft.outbox.push(
          effect({
            type: "pairing/client/cancel pairing",
            channel: state.loginState.login.channel,
          }),
        );
        break;
      }
      default:
        action satisfies never;
    }
  });
}
