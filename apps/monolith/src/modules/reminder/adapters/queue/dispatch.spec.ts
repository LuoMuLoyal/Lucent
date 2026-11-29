import { ReminderDispatchQueue } from './dispatch.js';
import type { BullmqQueueFactory } from '../../../../common/queue/queue.factory.js';
import type { ReminderDispatcher } from '../../application/ports/delivery-services.js';

interface CapturedQueue {
  name: string;
  upsertJobScheduler: ReturnType<typeof vi.fn>;
}

/**
 * 队列工厂桩。
 *
 * `consumes` 模拟进程角色：api 角色不建 Worker，也不该注册周期任务。
 * 默认 true，与 full 模式一致。
 */
function buildFactory(options: { available: boolean; consumes?: boolean }): {
  factory: BullmqQueueFactory;
  captured: CapturedQueue[];
} {
  const consumes = options.consumes ?? true;
  const captured: CapturedQueue[] = [];

  if (!options.available) {
    return {
      factory: {
        isAvailable: false,
        consumes,
        createQueue: () => ({ queue: null, worker: null }),
      } as unknown as BullmqQueueFactory,
      captured,
    };
  }

  const createQueue = (createOptions: { name: string }) => {
    const queue: CapturedQueue = {
      name: createOptions.name,
      upsertJobScheduler: vi.fn().mockResolvedValue(undefined),
    };
    captured.push(queue);
    return { queue: queue as unknown, worker: { on: vi.fn(), close: vi.fn() } };
  };

  return {
    factory: {
      isAvailable: true,
      consumes,
      createQueue,
    } as unknown as BullmqQueueFactory,
    captured,
  };
}

function buildDispatcher(): ReminderDispatcher {
  return {
    dispatchDueReminders: vi.fn().mockResolvedValue(undefined),
  } as unknown as ReminderDispatcher;
}

describe('ReminderDispatchQueue', () => {
  it('registers the repeatable job when Redis is available and the role consumes', async () => {
    const { factory, captured } = buildFactory({ available: true });
    const queue = new ReminderDispatchQueue(factory, buildDispatcher());

    await queue.registerSchedule();

    expect(captured).toHaveLength(1);
    expect(captured[0]!.name).toBe('lucent-reminder-dispatch');
    expect(captured[0]!.upsertJobScheduler).toHaveBeenCalledTimes(1);
  });

  it('skips silently when Redis is not configured', async () => {
    const { factory, captured } = buildFactory({ available: false });
    const queue = new ReminderDispatchQueue(factory, buildDispatcher());

    await queue.registerSchedule();

    expect(captured).toHaveLength(0);
  });

  // 进程分工：api 角色不建 Worker，因此也不该注册周期任务。
  //
  // 这条必须单独测：`upsertJobScheduler` 幂等，两边都注册**不会**重复执行 ——
  // 运行时没有任何可见症状。真实代价是「谁负责这条周期任务」被写在不负责
  // 执行的进程上：api 重启会重置 reminder 规则，而真正干活的 worker 没变。
  it('does not register when the process does not consume (WORKER_MODE=api)', async () => {
    const { factory, captured } = buildFactory({
      available: true,
      consumes: false,
    });
    const queue = new ReminderDispatchQueue(factory, buildDispatcher());

    await queue.registerSchedule();

    expect(captured).toHaveLength(0);
  });

  it('is idempotent on repeated calls', async () => {
    const { factory, captured } = buildFactory({ available: true });
    const queue = new ReminderDispatchQueue(factory, buildDispatcher());

    await queue.registerSchedule();
    await queue.registerSchedule();

    // 幂等：第二次调用只更新已存在的定义，不产生第二条节奏。
    expect(captured).toHaveLength(1);
    expect(captured[0]!.upsertJobScheduler).toHaveBeenCalledTimes(1);
  });

  it('registers the scheduler with the minute cadence in UTC', async () => {
    const { factory, captured } = buildFactory({ available: true });
    const queue = new ReminderDispatchQueue(factory, buildDispatcher());

    await queue.registerSchedule();

    expect(captured[0]!.upsertJobScheduler).toHaveBeenCalledWith(
      'reminder-dispatch',
      expect.objectContaining({ tz: 'UTC' }),
      expect.objectContaining({ name: 'reminder-dispatch' }),
    );
  });
});
