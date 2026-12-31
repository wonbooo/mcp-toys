const topic = 'deskling-local-diagnostics';
export type WindowSample = { view: string; bootMs: number; requests: number };
export function registerDiagnostics(view: string) {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(topic);
  let requests = 0;
  let bootMs = 0;
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (entry.entryType === 'paint' && entry.name === 'first-contentful-paint')
        bootMs = Math.round(entry.startTime);
      if (
        entry.entryType === 'resource' &&
        ['fetch', 'xmlhttprequest'].includes((entry as PerformanceResourceTiming).initiatorType)
      )
        requests++;
    }
  });
  for (const type of ['resource', 'paint']) {
    if (PerformanceObserver.supportedEntryTypes.includes(type))
      observer.observe({ type, buffered: true });
  }
  channel.onmessage = ({ data }) => {
    if (data?.kind === 'sample') channel.postMessage({ id: data.id, view, bootMs, requests });
  };
  window.addEventListener(
    'pagehide',
    () => {
      observer.disconnect();
      channel.close();
    },
    { once: true },
  );
}
export async function sampleViews() {
  if (typeof BroadcastChannel === 'undefined') return [];
  const channel = new BroadcastChannel(topic);
  const id = crypto.randomUUID();
  const samples: WindowSample[] = [];
  channel.onmessage = ({ data }) => {
    if (data?.id === id && typeof data.view === 'string')
      samples.push({ view: data.view, bootMs: data.bootMs, requests: data.requests });
  };
  channel.postMessage({ kind: 'sample', id });
  await new Promise((resolve) => window.setTimeout(resolve, 400));
  channel.close();
  return samples;
}
