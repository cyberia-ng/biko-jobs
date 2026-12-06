import type { IWorkerThread } from "@biko-jobs/api-client/crypto/context.ts";
import type {
  CryptoRPCRequest,
  CryptoRPCResponse,
} from "@biko-jobs/api-client/crypto/worker/messages.ts";
import type { RPCMessage } from "@biko-jobs/api-client/crypto/worker/rpc.ts";
import { Worker } from "node:worker_threads";

export class CryptoNodeWorker implements IWorkerThread<
  RPCMessage<CryptoRPCRequest>,
  RPCMessage<CryptoRPCResponse>
> {
  onmessage: ((msg: RPCMessage<CryptoRPCResponse>) => void) | undefined;
  onerror: ((error: unknown) => void) | undefined;
  private worker: Worker;

  constructor() {
    this.worker = this.startWorker();
  }

  private startWorker(): Worker {
    const worker = new Worker(new URL("./worker.ts", import.meta.url));
    worker.on("error", (error) => {
      console.error(error);
      this.worker = this.startWorker();
      this.onerror?.(error);
    });
    worker.on("message", (msg: RPCMessage<CryptoRPCResponse>) => this.onmessage?.(msg));
    return worker;
  }

  postMessage(msg: RPCMessage<CryptoRPCRequest>) {
    this.worker.postMessage(msg);
  }

  terminate() {
    this.worker.terminate().catch(console.error);
  }
}
