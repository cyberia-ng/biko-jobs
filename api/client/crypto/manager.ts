import uniqueId from "lodash/uniqueId.js";
import type { ClientMessage, RPCMessage, ServerMessage } from "./rpc-types.ts";

export type CryptoWorkerManagerOpts = {
  onError: (err: unknown) => void;
};

export class CryptoWorkerManager {
  private worker: Worker;
  private opts: CryptoWorkerManagerOpts;
  private inFlightRequests: Map<string, (data: ClientMessage) => void>;

  constructor(opts: CryptoWorkerManagerOpts) {
    this.opts = opts;
    this.worker = this.startWorker();
    this.inFlightRequests = new Map();
  }

  private startWorker(): Worker {
    const worker = new Worker(new URL("./worker.ts", import.meta.url));
    worker.onerror = (evt) => {
      this.opts.onError(evt);
      this.worker = this.startWorker();
    };
    worker.onmessage = (evt: MessageEvent<RPCMessage<ClientMessage>>) =>
      this.handleMessage(evt.data);
    return worker;
  }

  private handleMessage(msg: RPCMessage<ClientMessage>) {
    const requestCb = this.inFlightRequests.get(msg.requestId);
    this.inFlightRequests.delete(msg.requestId);
    requestCb?.(msg.message);
  }

  private rpc(message: ServerMessage) {
    const requestId = uniqueId();
    return new Promise<ClientMessage>((res) => {
      this.inFlightRequests.set(requestId, res);
      this.worker.postMessage({ requestId, message } satisfies RPCMessage<ServerMessage>);
    });
  }

  async ping() {
    const response = await this.rpc({ type: "ping" });
    if (response.type !== "pong") {
      throw new Error("ping did not pong");
    }
  }
}
