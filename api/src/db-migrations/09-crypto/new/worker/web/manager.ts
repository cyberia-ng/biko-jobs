import type { IWorkerThread } from "@biko-jobs/api-client/crypto/context.ts";
import type {
  CryptoRPCRequest,
  CryptoRPCResponse,
} from "@biko-jobs/api-client/crypto/worker/messages.ts";
import type { RPCMessage } from "@biko-jobs/api-client/crypto/worker/rpc.ts";

export class CryptoWebWorker implements IWorkerThread<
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
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onerror = (evt) => {
      console.error(evt);
      this.worker = this.startWorker();
      this.onerror?.(evt.error);
    };
    worker.onmessage = (evt: MessageEvent<RPCMessage<CryptoRPCResponse>>) =>
      this.onmessage?.(evt.data);
    return worker;
  }

  postMessage(msg: RPCMessage<CryptoRPCRequest>) {
    this.worker.postMessage(msg);
  }

  terminate() {
    this.worker.terminate();
  }
}
