import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { VictoriaLogsStream } from './victorialogs-stream.js';

interface Captured {
  body: string;
  contentType: string | undefined;
}

/**
 * Starts a one-shot HTTP sink, feeds `lines` into a fresh stream, and resolves
 * with the request body the sink received.
 */
function captureIngest(lines: string[]): Promise<Captured> {
  return new Promise((resolve, reject) => {
    const server: Server = createServer((req: IncomingMessage, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        res.writeHead(204);
        res.end();
        const contentType = req.headers['content-type'];
        server.close(() => {
          resolve({
            body: Buffer.concat(chunks).toString('utf8'),
            contentType,
          });
        });
      });
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      const stream = new VictoriaLogsStream({
        url: `http://127.0.0.1:${port}/insert/jsonline`,
        batchCount: 100,
      });
      for (const line of lines) {
        stream.write(`${line}\n`);
      }
      stream.end();
    });
  });
}

function entries(body: string): Array<Record<string, unknown>> {
  return body
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe('VictoriaLogsStream', () => {
  it('copies message onto _msg (VictoriaLogs requires the _msg field)', async () => {
    const { body } = await captureIngest([
      JSON.stringify({
        message: 'hello world',
        level: 'info',
        context: 'Test',
      }),
    ]);

    const [entry] = entries(body);
    expect(entry!['_msg']).toBe('hello world');
    // message stays for non-VictoriaLogs consumers of the same JSON lines.
    expect(entry!['message']).toBe('hello world');
    expect(entry!['level']).toBe('info');
  });

  it('maps timestamp onto _time for event-time indexing', async () => {
    const { body } = await captureIngest([
      JSON.stringify({
        message: 'timed',
        timestamp: '2026-09-15T12:00:00.000Z',
      }),
    ]);

    expect(entries(body)[0]!['_time']).toBe('2026-09-15T12:00:00.000Z');
  });

  // ── OTLP/JSON 字段名（pino 的当前输出）────────────────────────────
  // VictoriaLogs 侧必须能读这些行，否则"OO 出问题切回 Victoria"就变成空日志。
  describe('OTLP/JSON log-record fields', () => {
    it('derives _msg from body and mirrors it onto message', async () => {
      const { body } = await captureIngest([
        JSON.stringify({
          timeUnixNano: '1796032223879336000',
          severityText: 'INFO',
          severityNumber: 9,
          body: 'hello from body',
          attributes: { context: 'Test' },
        }),
      ]);

      const [entry] = entries(body);
      expect(entry!['_msg']).toBe('hello from body');
      // Victoria 侧按旧名写的查询与看板不需要改。
      expect(entry!['message']).toBe('hello from body');
    });

    it('converts timeUnixNano into an RFC3339 _time', async () => {
      const { body } = await captureIngest([
        JSON.stringify({
          // Unix 1700000000s —— 2023-11-14T22:13:20Z，一个可独立验证的取值。
          timeUnixNano: '1700000000000000000',
          body: 'timed',
        }),
      ]);

      // 纳秒字符串已超出 JS number 精度，必须整体转换而不是截断成秒。
      expect(entries(body)[0]!['_time']).toBe('2023-11-14T22:13:20.000Z');
    });

    it('mirrors severityText and trace/span ids onto the legacy query names', async () => {
      const { body } = await captureIngest([
        JSON.stringify({
          timeUnixNano: '1796032223879336000',
          severityText: 'ERROR',
          body: 'failed',
          traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
          spanId: '00f067aa0ba902b7',
        }),
      ]);

      const [entry] = entries(body);
      expect(entry!['level']).toBe('ERROR');
      expect(entry!['trace_id']).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
      expect(entry!['span_id']).toBe('00f067aa0ba902b7');
    });

    it('keeps legacy fields when both shapes are present', async () => {
      const { body } = await captureIngest([
        JSON.stringify({
          message: 'legacy wins',
          timestamp: '2026-09-15T12:00:00.000Z',
          level: 'warn',
          trace_id: 'legacy-trace',
          body: 'otlp body',
          timeUnixNano: '1796032223879336000',
          severityText: 'ERROR',
          traceId: 'otlp-trace',
        }),
      ]);

      const [entry] = entries(body);
      expect(entry!['message']).toBe('legacy wins');
      expect(entry!['level']).toBe('warn');
      expect(entry!['trace_id']).toBe('legacy-trace');
      expect(entry!['_time']).toBe('2026-09-15T12:00:00.000Z');
    });

    it('falls back to the injected timestamp when timeUnixNano is malformed', async () => {
      const { body } = await captureIngest([
        JSON.stringify({ timeUnixNano: 'not-a-number', body: 'x' }),
      ]);

      const [entry] = entries(body);
      expect(entry!['_msg']).toBe('x');
      expect(typeof entry!['_time']).toBe('string');
      expect(entry!['_time']).not.toBe('not-a-number');
    });
  });

  it('does not overwrite an explicit _msg or _time supplied by the caller', async () => {
    const { body } = await captureIngest([
      JSON.stringify({
        message: 'from message',
        _msg: 'explicit',
        timestamp: '2026-09-15T12:00:00.000Z',
        _time: 'explicit-time',
      }),
    ]);

    const [entry] = entries(body);
    expect(entry!['_msg']).toBe('explicit');
    expect(entry!['_time']).toBe('explicit-time');
  });

  it('falls back to an empty _msg when message is absent', async () => {
    const { body } = await captureIngest([JSON.stringify({ level: 'info' })]);

    expect(entries(body)[0]!['_msg']).toBe('');
  });

  it('batches multiple entries as newline-delimited JSON', async () => {
    const { body, contentType } = await captureIngest([
      JSON.stringify({ message: 'one', timestamp: '2026-09-15T12:00:01.000Z' }),
      JSON.stringify({ message: 'two', timestamp: '2026-09-15T12:00:02.000Z' }),
    ]);

    expect(contentType).toBe('application/x-ndjson');
    const parsed = entries(body);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]!['_msg']).toBe('one');
    expect(parsed[1]!['_msg']).toBe('two');
  });

  it('forwards a non-JSON line instead of dropping it', async () => {
    const { body } = await captureIngest(['not json at all']);

    const [entry] = entries(body);
    expect(entry!['_msg']).toBe('not json at all');
    expect(typeof entry!['_time']).toBe('string');
  });

  // ── Bounded retry and drop accounting (D7) ──────────────────────────────
  //
  // 2026-11-28: 151 "VictoriaLogs ingest timed out" warnings, each one a batch
  // silently discarded — and they clustered in the outage window, i.e. the
  // logs that vanished were the ones describing the outage.
  describe('failure handling', () => {
    it('counts lines as dropped only after the retry budget is exhausted', async () => {
      const warnings: string[] = [];
      // Port 9 (discard) is reliably closed on 127.0.0.1 in CI.
      const stream = new VictoriaLogsStream({
        url: 'http://127.0.0.1:9/insert/jsonline',
        batchCount: 1,
        timeoutMs: 50,
        onWarn: (message) => warnings.push(message),
      });

      stream.write(`${JSON.stringify({ message: 'lost' })}\n`);
      // Let the retry chain (250ms + 1000ms backoff) run to completion.
      await new Promise((resolve) => setTimeout(resolve, 2_000));

      expect(stream.droppedLineCount).toBe(1);
      expect(stream.failedFlushCount).toBe(1);
      expect(warnings.some((w) => w.includes('retrying'))).toBe(true);
      expect(warnings.some((w) => w.includes('dropped 1 log lines'))).toBe(
        true,
      );
    });

    it('still delivers when the first attempt fails but a retry succeeds', async () => {
      let attempts = 0;
      let bodies = 0;
      const server: Server = createServer((req, res) => {
        attempts += 1;
        req.resume();
        req.on('end', () => {
          if (attempts === 1) {
            // First attempt fails, forcing the retry path.
            res.writeHead(503);
            res.end();
            return;
          }
          bodies += 1;
          res.writeHead(204);
          res.end();
        });
      });
      await new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', resolve);
      });
      const { port } = server.address() as AddressInfo;

      const stream = new VictoriaLogsStream({
        url: `http://127.0.0.1:${port}/insert/jsonline`,
        batchCount: 1,
        timeoutMs: 500,
      });
      stream.write(`${JSON.stringify({ message: 'retried' })}\n`);

      await new Promise((resolve) => setTimeout(resolve, 1_500));
      server.close();

      expect(attempts).toBeGreaterThanOrEqual(2);
      expect(bodies).toBe(1);
      expect(stream.droppedLineCount).toBe(0);
    });

    it('caps the buffer and counts overflow instead of growing without bound', () => {
      const warnings: string[] = [];
      const stream = new VictoriaLogsStream({
        // Unroutable so nothing drains the buffer.
        url: 'http://127.0.0.1:9/insert/jsonline',
        // Large batch so writes do not trigger a flush.
        batchCount: 100_000,
        batchIntervalMs: 60_000,
        timeoutMs: 20,
        maxBufferedLines: 5,
        onWarn: (message) => warnings.push(message),
      });

      for (let i = 0; i < 12; i += 1) {
        stream.write(`${JSON.stringify({ message: `line-${String(i)}` })}\n`);
      }

      // 12 written, 5 retained → 7 overflowed.
      expect(stream.droppedLineCount).toBe(7);
      expect(warnings.some((w) => w.includes('exceeded 5 lines'))).toBe(true);
    });
  });
});
