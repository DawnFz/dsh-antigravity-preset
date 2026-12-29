/** Run only the bounded text page, never a session handle, off the Host thread. */
import { parentPort, workerData } from 'node:worker_threads';

const pattern = new RegExp(workerData.source, workerData.flags);
parentPort.on('message', (texts) => {
  parentPort.postMessage(texts.map((text) => text.search(pattern)));
});
