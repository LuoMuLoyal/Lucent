/**
 * 读取某锚点日期的日报范围趋势聚合（周/月 + 上一等长窗口）。
 *
 * 查询范围覆盖上一窗口起点到当前窗口终点，由领域纯函数完成逐日空档与均值
 * 计算；HTTP 层已校验日期与 period，这里只负责解析/默认值。
 */
import { Injectable } from '@nestjs/common';
import { parseDateOnly } from '../../../../common/index.js';
import { Records } from '../../domain/record/records.js';
import {
  buildRecordTrendReport,
  resolveRecordTrendWindow,
  type RecordTrendPeriod,
  type RecordTrendReport,
} from '../../domain/record/trend.js';

@Injectable()
export class GetTrends {
  constructor(private readonly records: Records) {}

  async execute(
    userId: string,
    date: string,
    period: RecordTrendPeriod = 'week',
  ): Promise<RecordTrendReport> {
    const anchor = parseDateOnly(date);
    const window = resolveRecordTrendWindow(anchor, period);
    const rows = await this.records.listTrendRows(
      userId,
      window.previousStart,
      window.end,
    );
    return buildRecordTrendReport(rows, anchor, period);
  }
}
