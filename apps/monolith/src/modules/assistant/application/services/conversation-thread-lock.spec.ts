import { describe, expect, it } from 'vitest';
import { ConversationThreadLock } from './conversation-thread-lock.js';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('ConversationThreadLock', () => {
  it('serializes operations on the same conversation', async () => {
    const lock = new ConversationThreadLock();
    const gate = deferred<undefined>();
    const started = deferred<undefined>();
    const order: string[] = [];

    const first = lock.run('u1', 'c1', () => {
      order.push('first:start');
      started.resolve(undefined);
      return gate.promise.then(() => {
        order.push('first:end');
        return 1;
      });
    });
    const second = lock.run('u1', 'c1', () => {
      order.push('second:start');
      return Promise.resolve(2);
    });

    await started.promise;
    expect(order).toEqual(['first:start']);
    gate.resolve(undefined);
    await expect(Promise.all([first, second])).resolves.toEqual([1, 2]);
    expect(order).toEqual(['first:start', 'first:end', 'second:start']);
  });

  it('does not block other conversations or users', async () => {
    const lock = new ConversationThreadLock();
    const gate = deferred<undefined>();
    const order: string[] = [];

    const first = lock.run('u1', 'c1', () => {
      order.push('c1:start');
      return gate.promise.then(() => 'c1');
    });
    const other = lock.run('u1', 'c2', () => {
      order.push('c2');
      return Promise.resolve('c2');
    });
    await expect(other).resolves.toBe('c2');
    expect(order).toEqual(['c1:start', 'c2']);
    gate.resolve(undefined);
    await expect(first).resolves.toBe('c1');
  });

  it('releases the lock when a task fails', async () => {
    const lock = new ConversationThreadLock();

    await expect(
      lock.run('u1', 'c1', () => Promise.reject(new Error('boom'))),
    ).rejects.toThrow('boom');
    await expect(
      lock.run('u1', 'c1', () => Promise.resolve('ok')),
    ).resolves.toBe('ok');
  });
});
