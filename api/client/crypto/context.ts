import { CryptoWorkerManager } from "@biko-jobs/api-client/crypto/manager.ts";

export class CryptoContext {
  workerManager: CryptoWorkerManager;

  constructor() {
    this.workerManager = new CryptoWorkerManager();
  }

  close() {
    this.workerManager.close();
  }
}
