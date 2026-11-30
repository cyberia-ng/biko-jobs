import "temporal-polyfill/global";
import { describe, expect, test } from "vitest";
import type {
  AuthToken,
  Bytes,
  MasterKeyPair,
  MasterKeyPublic,
  Stream,
  StreamEvent,
} from "@biko-jobs/api-client";
import {
  isLoading,
  type BlobUUID,
  type State,
  type StreamName,
} from "../../src/service-state/state.ts";
import { initialState as initialPersistentState } from "../../src/service-state/persistent/state.ts";
import type { Effect, Effector } from "../../src/service-state/effects.ts";
import { Store } from "../../src/service-state/store.ts";
import type { StreamAction } from "../../src/service-state/persistent/action.ts";
import type { Action } from "../../src/service-state/action.ts";
import { reducer } from "../../src/service-state/reducer/index.ts";
import { create } from "mutative";

type IMockEffector = { effector: Effector };
class MockEffector implements IMockEffector {
  streams: Map<StreamName, StreamEvent[]>;
  blobs: Map<BlobUUID, Bytes>;
  effectLog: Array<Effect>;
  constructor() {
    this.streams = new Map();
    this.blobs = new Map();
    this.effectLog = [];
  }

  async effector(effect: Effect, dispatch: (action: Action) => void) {
    await new Promise((res) => setTimeout(res, 0));
    this.effectLog.push(effect);
    switch (effect.type) {
      case "service/create stream": {
        this.streams.set(effect.name, []);
        effect.after({ name: effect.name } as Stream).forEach(dispatch);
        break;
      }
      case "service/post stream event": {
        const stream = this.streams.get(effect.event.stream.name);
        if (stream === undefined) break;
        stream.push(effect.event);
        break;
      }
      case "service/put blob": {
        if (!this.streams.has(effect.blob.stream.name)) break;
        this.blobs.set(effect.blob.uuid, effect.blob.data);
        break;
      }
      case "photos/process photo": {
        effect
          .after({
            streamName: effect.streamName,
            fullSize: {
              uuid: effect.fullSizeUUID,
              data: await effect.blob.bytes(),
            },
            thumbnail: {
              uuid: effect.thumbnailUUID,
              data: Buffer.from("fake thumbnail", "utf-8"),
            },
          })
          .forEach(dispatch);
        break;
      }
    }
  }
}

const loggedInState: State = {
  loginState: {
    masterKeys: [
      { key: "fake master public key" as any as MasterKeyPublic, savedPassword: "some password" },
    ],
    login: {
      type: "master key",
      masterKey: "fake master key pair" as any as MasterKeyPair,
      cachedAuthToken: "fake auth token" as any as AuthToken,
      pairingState: { type: "not pairing" },
    },
  },
  serviceState: { persistent: initialPersistentState, streams: new Map(), pendingTasks: [] },
  outbox: [],
  errors: [],
};

function settled(store: Store): Promise<void> {
  return new Promise((res) => {
    const unsub = store.subscribe(() => {
      if (!isLoading(store.getSnapshot())) {
        res();
        unsub();
      }
    });
  });
}

function makeStore() {
  const mockEffector = new MockEffector();
  const store = new Store(
    mockEffector.effector.bind(mockEffector),
    () => Promise.reject(new Error("not implemented")),
    loggedInState,
  );
  return { store, mockEffector };
}

describe("job creation", () => {
  test("job creation works", async () => {
    const { store } = makeStore();
    store.dispatch({ type: "service/create stream", name: "some stream" });
    await settled(store);
    expect(store.getSnapshot().serviceState.streams.has("some stream")).toBe(true);
  });

  test("job creation and immediate data submission works", async () => {
    const { store, mockEffector } = makeStore();
    store.dispatch({ type: "service/create stream", name: "some job" });
    const upsertAction: StreamAction = {
      version: 3,
      type: "job action",
      timestamp: Temporal.Now.instant(),
      jobAction: {
        type: "upsert job",
        customerName: "some customer",
        customerPhoneNumber: "1",
        description: "some description",
        images: [],
      },
    };
    const actionUUID = crypto.randomUUID();
    store.dispatch({
      type: "service/dispatch stream action",
      streamName: "some job",
      eventUUID: actionUUID,
      action: upsertAction,
    });
    await settled(store);
    const job = store.getSnapshot().serviceState.persistent.jobs.get("some job");
    expect(job).toBeDefined();
    expect(job!.customerName).toBe("some customer");
    const streamActions = mockEffector.streams.get("some job");
    expect(streamActions).toHaveLength(1);
    expect(streamActions![0]!.uuid).toBe(actionUUID);
    expect(streamActions![0]!.data).toStrictEqual(upsertAction);
  });
});

describe("job edit", () => {
  test("photo submission works with existing stream", async () => {
    const { store, mockEffector } = makeStore();
    store.dispatch({ type: "service/create stream", name: "some job" });
    await settled(store);
    const fakePhoto = Buffer.from([1, 2, 3]);
    const fakePhotoBlob = new Blob([fakePhoto]);
    const fullSizeUUID = crypto.randomUUID();
    const thumbnailUUID = crypto.randomUUID();
    store.dispatch({
      type: "photo/process photo",
      streamName: "some job",
      fullSizeUUID,
      thumbnailUUID,
      blob: fakePhotoBlob,
    });
    await settled(store);
    expect(mockEffector.blobs.get(fullSizeUUID)).toStrictEqual(new Uint8Array(fakePhoto));
    expect(mockEffector.blobs.get(thumbnailUUID)).toBeDefined();
  });

  test("photo submission works with new stream", async () => {
    const { store, mockEffector } = makeStore();
    const fakePhoto = Buffer.from([1, 2, 3]);
    const fakePhotoBlob = new Blob([fakePhoto]);
    const fullSizeUUID = crypto.randomUUID();
    const thumbnailUUID = crypto.randomUUID();
    store.dispatch({
      type: "photo/process photo",
      streamName: "some job",
      fullSizeUUID,
      thumbnailUUID,
      blob: fakePhotoBlob,
    });
    await settled(store);
    store.dispatch({ type: "service/create stream", name: "some job" });
    await settled(store);
    expect(mockEffector.blobs.get(fullSizeUUID)).toStrictEqual(new Uint8Array(fakePhoto));
    expect(mockEffector.blobs.get(thumbnailUUID)).toBeDefined();
  });

  test("event is submitted only after jobs are uploaded", async () => {
    const jobId = "some job";
    const upsertAction: StreamAction = {
      version: 3,
      type: "job action",
      timestamp: Temporal.Now.instant(),
      jobAction: {
        type: "upsert job",
        customerName: "some customer",
        customerPhoneNumber: "1",
        description: "some description",
        images: [],
      },
    };
    let state = create(loggedInState, (draft) => {
      draft.serviceState.streams.set(jobId, { name: jobId } as Stream);
    });
    state = reducer(state, {
      type: "photo/process photo",
      streamName: jobId,
      fullSizeUUID: crypto.randomUUID(),
      thumbnailUUID: crypto.randomUUID(),
      blob: new Blob([Buffer.from([1, 2, 3])]),
    });
    state = reducer(state, {
      type: "service/dispatch stream action",
      streamName: jobId,
      eventUUID: crypto.randomUUID(),
      action: upsertAction,
    });
    expect(state.outbox.map((i) => i.effect.type)).not.toContain("service/post stream event");
  });
});
