import { earlySteps, type EarlyRequest } from './aerial';
import { run } from './steps';

self.onmessage = (e: MessageEvent<EarlyRequest>) => {
  const answer = run(earlySteps(e.data));
  const moved = new Set<Transferable>([answer.roadMap.buffer as ArrayBuffer]);
  for (const b of answer.blocks) {
    if (b.index) moved.add(b.index.buffer as ArrayBuffer);
    for (const a of Object.values(b.attributes)) moved.add(a.array.buffer as ArrayBuffer);
  }
  (self as unknown as Worker).postMessage(answer, [...moved]);
};
