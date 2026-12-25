import { timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';

export function createOperations(
  checks: Record<string, () => Promise<unknown>>,
  metricsToken?: string,
  collect?: () => Promise<Record<string, number>>,
) {
  let stopping = false;
  let running: Promise<boolean> | undefined;
  let ready = false;
  const counts = new Map<number, number>();
  let duration = 0;
  let requests = 0;
  async function check() {
    if (stopping) return false;
    if (!running)
      running = Promise.all(
        Object.values(checks).map(async (fn) => {
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            await Promise.race([
              fn(),
              new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error('Readiness timeout')), 2000);
              }),
            ]);
            return true;
          } catch {
            return false;
          } finally {
            clearTimeout(timer);
          }
        }),
      )
        .then((values) => {
          ready = !stopping && values.every(Boolean);
          return ready;
        })
        .finally(() => {
          running = undefined;
        });
    return running;
  }
  const observe: RequestHandler = (request, response, next) => {
    const started = performance.now();
    response.once('finish', () => {
      if (['/health', '/ready', '/metrics'].includes(request.path)) return;
      requests++;
      duration += (performance.now() - started) / 1000;
      counts.set(response.statusCode, (counts.get(response.statusCode) ?? 0) + 1);
    });
    next();
  };
  const metrics: RequestHandler = async (request, response) => {
    const supplied = Buffer.from(request.get('authorization') ?? '');
    const expected = Buffer.from(`Bearer ${metricsToken ?? ''}`);
    if (
      !metricsToken ||
      supplied.length !== expected.length ||
      !timingSafeEqual(supplied, expected)
    ) {
      response.status(401).end();
      return;
    }
    let gauges: Record<string, number> = {};
    try {
      gauges = (await collect?.()) ?? {};
    } catch {
      response.status(503).end();
      return;
    }
    response
      .type('text/plain; version=0.0.4')
      .send(
        [
          ...Object.entries(gauges).flatMap(([name, value]) => [
            `# TYPE ${name} gauge`,
            `${name} ${value}`,
          ]),
          '# TYPE expense_ready gauge',
          `expense_ready ${ready && !stopping ? 1 : 0}`,
          '# TYPE expense_http_requests_total counter',
          ...[...counts].map(
            ([status, count]) => `expense_http_requests_total{status="${status}"} ${count}`,
          ),
          '# TYPE expense_http_request_duration_seconds summary',
          `expense_http_request_duration_seconds_sum ${duration}`,
          `expense_http_request_duration_seconds_count ${requests}`,
          '',
        ].join('\n'),
      );
  };
  return {
    check,
    observe,
    metrics,
    stop() {
      stopping = true;
      ready = false;
    },
  };
}
