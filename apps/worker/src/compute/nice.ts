/**
 * Nice value of a compute thread (WORKER_COMPUTE_NICE, default 10, 0 = unchanged). The scheduled
 * rounds keep a core busy for half an hour; the web app and the other containers on the host come
 * first. On Linux the nice value belongs to the thread, and setpriority(pid 0) reaches only the
 * calling one: the worker's event loop and the libuv pool keep theirs. Elsewhere pid 0 is the whole
 * process, so it is left alone there.
 */
export function computeNice(env: NodeJS.ProcessEnv = process.env): number {
  const n = Math.trunc(Number(env.WORKER_COMPUTE_NICE ?? 10));
  return Number.isFinite(n) ? Math.min(19, Math.max(0, n)) : 10;
}
