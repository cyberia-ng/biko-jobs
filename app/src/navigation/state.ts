export type State =
  | {
      screen: "kanban" | "new job" | "archive" | "bulk actions" | "login" | "errors";
    }
  | { screen: "job detail"; uuid: string }
  | { screen: "edit job"; uuid: string }
  | { screen: "client pairing"; channelId: string };

export const basicScreen = (
  screen: "kanban" | "new job" | "archive" | "bulk actions" | "login" | "errors",
): State => ({
  screen,
});

export const jobDetail = (uuid: string): State => ({ screen: "job detail", uuid });
export const editJob = (uuid: string): State => ({ screen: "edit job", uuid });
export const clientPairing = (channelId: string): State => ({
  screen: "client pairing",
  channelId,
});

export const initialState: State = {
  screen: "login",
};

export function deserialize(hash: string): State | undefined {
  if (hash.length === 0) {
    return initialState;
  }
  const components = hash.split("/").map(decodeURIComponent);
  switch (components.shift()) {
    case "kanban":
      return basicScreen("kanban");
    case "new-job":
      return basicScreen("new job");
    case "archive":
      return basicScreen("archive");
    case "bulk-actions":
      return basicScreen("bulk actions");
    case "login":
      return basicScreen("login");
    case "errors":
      return basicScreen("errors");
    case "job-detail": {
      const uuid = components.shift();
      if (uuid === undefined) return undefined;
      return jobDetail(uuid);
    }
    case "edit-job": {
      const uuid = components.shift();
      if (uuid === undefined) return undefined;
      return editJob(uuid);
    }
    case "client-pairing":
      const pairingChannelId = components.shift();
      if (pairingChannelId === undefined) return undefined;
      return clientPairing(pairingChannelId);
    default:
      return undefined;
  }
}

export function serialize(state: State): string {
  const components: string[] = [];
  switch (state.screen) {
    case "kanban":
      components.push("kanban");
      break;
    case "new job":
      components.push("new-job");
      break;
    case "login":
      components.push("login");
      break;
    case "client pairing":
      components.push("client-pairing");
      components.push(state.channelId);
      break;
    case "archive":
      components.push("archive");
      break;
    case "job detail":
      components.push("job-detail");
      components.push(state.uuid);
      break;
    case "edit job":
      components.push("edit-job");
      components.push(state.uuid);
      break;
    case "bulk actions":
      components.push("bulk-actions");
      break;
    case "errors":
      components.push("errors");
      break;
    default:
      state satisfies never;
  }
  return components.map(encodeURIComponent).join("/");
}
