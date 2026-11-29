/**
 * 导出队列端口 —— 应用层不依赖 BullMQ 或队列注册表。
 *
 * ## 为什么端口只有两个方法
 *
 * 应用层只需要「队列能用吗」与「投一个任务进去」。重试策略、退避、保留条数
 * 都是队列实现的事（`adapters/queue/export-queue.ts`）。
 */
export interface ExportJob {
  exportRequestId: string;
  userId: string;
  language: string;
}

export abstract class ExportQueue {
  /** 该部署是否配置了队列（未配置时调用方走同步内联处理）。 */
  abstract get isConfigured(): boolean;

  /**
   * 本进程是否允许**自己**执行导出重活。
   *
   * 单进程（`full`）为 `true`：队列不可用时回退同步处理，任务不丢。
   * 拆分后的 `api` 进程为 `false`：它只入队、永不执行重活，投递失败时由
   * 调用方如实报依赖不可用，而不是把 CPU 重活拉回 HTTP 事件循环。
   *
   * 由端口而不是应用层判断：角色是部署事实，应用层不该知道 `WORKER_MODE`。
   */
  abstract get canRunInline(): boolean;

  /**
   * 投递一个导出任务。
   *
   * @throws 队列不可用或投递失败时拒绝——调用方据此决定回退还是失败。
   */
  abstract enqueue(job: ExportJob): Promise<void>;
}
