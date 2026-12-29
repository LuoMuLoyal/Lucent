import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { or, type Condition } from '@prisma/orm-postgres/orm-client';
import { PrismaService } from '../../../../prisma/index.js';
import type { Contract } from '../../../../../generated/prisma8/contract.d.js';
import { now } from '../../../../common/index.js';
import { unwrapResult } from '../../../../common/result/index.js';
import { AuditLogService } from '../../../audit-log/index.js';
import {
  adminResourceSortFields,
  type AdminResource,
} from '../../constants/resource-registry.js';
import type { AdminResourceListQueryDto } from '../../application/ports/admin-data.js';

/** A Prisma result row — columns vary per resource, values are untyped. */
type ResourceRow = Record<string, unknown>;

type DynamicCondition = Condition<Contract>;

type DynamicColumn = {
  asc(): unknown;
  desc(): unknown;
  ilike(pattern: string): DynamicCondition;
};

type DynamicRow = Record<string, DynamicColumn>;

/**
 * Structural view of a Prisma 8 ORM collection, narrowed to the operations the
 * generic data layer needs. The runtime collection delegate is reached through
 * one controlled cast rather than widening to `any`.
 */
interface ResourceCollection {
  where(
    filter: ResourceRow | ((row: DynamicRow) => unknown),
  ): ResourceCollection;
  orderBy(selection: (row: DynamicRow) => unknown): ResourceCollection;
  offset(count: number): ResourceCollection;
  limit(count: number): ResourceCollection;
  first(): Promise<ResourceRow | null>;
  all(): Promise<ResourceRow[]>;
  create(data: ResourceRow): Promise<ResourceRow>;
  updateFirst(data: ResourceRow): Promise<ResourceRow | null>;
  deleteAndCount(): Promise<number>;
  aggregate(
    spec: (agg: { count(): unknown }) => { n: unknown },
  ): Promise<{ n: number }>;
}

export interface AdminResourcePage {
  items: ResourceRow[];
  total: number;
  page: number;
  limit: number;
}

/**
 * Generic read/write over any registered Prisma table for the admin console
 * (see `src/modules/admin/README.md`).
 *
 * Cross-module reads/writes straight against Prisma are an ADR-0009 controlled
 * exception for the admin surface; the `resource-registry` is the single place
 * that decides which columns exist, which are sensitive (`omitFields`), and
 * which are writable (`writableFields`). Writes are audited and reject any
 * undeclared column before Prisma sees it.
 */
@Injectable()
export class AdminDataService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  async list(
    resource: AdminResource,
    query: AdminResourceListQueryDto,
  ): Promise<AdminResourcePage> {
    const collection = this.collectionFor(resource);
    const filtered = this.applyWhere(collection, resource, query);
    const sortField = this.sortFieldFor(resource, query);
    const ordered = filtered.orderBy((row) => {
      const column = row[sortField];
      if (column == null) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: `Cannot sort resource '${resource.key}' by '${sortField}'`,
        });
      }
      return query.order === 'asc' ? column.asc() : column.desc();
    });
    const [rows, counted] = await Promise.all([
      ordered
        .offset((query.page - 1) * query.limit)
        .limit(query.limit)
        .all(),
      filtered.aggregate((agg) => ({ n: agg.count() })),
    ]);
    return {
      items: rows.map((row) => this.sanitize(resource, row)),
      total: counted.n,
      page: query.page,
      limit: query.limit,
    };
  }

  async getOne(resource: AdminResource, id: string): Promise<ResourceRow | null> {
    const collection = this.collectionFor(resource);
    const row = await this.applyRowWhere(collection, resource, id).first();
    return row === null ? null : this.sanitize(resource, row);
  }

  async create(
    actorUserId: string,
    resource: AdminResource,
    input: ResourceRow,
  ): Promise<ResourceRow> {
    this.assertWritable(resource);
    const data = this.pickWritable(resource, input);
    const collection = this.collectionFor(resource);
    const row = await this.runWrite(() => collection.create(data));
    await this.record(actorUserId, resource, 'admin.data.create', row);
    return this.sanitize(resource, row);
  }

  async update(
    actorUserId: string,
    resource: AdminResource,
    id: string,
    input: ResourceRow,
  ): Promise<ResourceRow | null> {
    this.assertWritable(resource);
    const data = this.pickWritable(resource, input);
    const collection = this.collectionFor(resource);
    const existing = await this.applyRowWhere(
      collection,
      resource,
      id,
    ).first();
    if (existing === null) return null;

    const row = await this.runWrite(() =>
      collection.where({ [resource.idField]: id }).updateFirst(data),
    );
    if (row === null) return null;
    await this.record(actorUserId, resource, 'admin.data.update', row);
    return this.sanitize(resource, row);
  }

  async remove(
    actorUserId: string,
    resource: AdminResource,
    id: string,
  ): Promise<boolean> {
    this.assertWritable(resource);
    const collection = this.collectionFor(resource);
    const existing = await this.applyRowWhere(
      collection,
      resource,
      id,
    ).first();
    if (existing === null) return false;

    // Soft-delete tables keep the row and stamp `deletedAt`; every other table
    // is removed outright.
    const removed = await this.runWrite(async () => {
      if (resource.softDelete) {
        const updated = await collection
          .where({ [resource.idField]: id })
          .updateFirst({ deletedAt: now() });
        return updated !== null;
      }
      const deleted = await collection
        .where({ [resource.idField]: id })
        .deleteAndCount();
      return deleted > 0;
    });
    if (!removed) return false;
    await this.record(actorUserId, resource, 'admin.data.delete', {
      [resource.idField]: id,
    });
    return true;
  }

  private collectionFor(resource: AdminResource): ResourceCollection {
    const orm = this.prisma.orm as unknown as Record<
      string,
      ResourceCollection | undefined
    >;
    const collectionName = `${resource.model.charAt(0).toUpperCase()}${resource.model.slice(1)}`;
    const collection = orm[collectionName];
    if (collection === undefined) {
      // Unreachable while the registry and Prisma schema agree; guards against
      // a registry entry that names a model Prisma no longer exposes.
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: `Unknown resource model: ${resource.model}`,
      });
    }
    return collection;
  }

  private applyRowWhere(
    collection: ResourceCollection,
    resource: AdminResource,
    id: string,
  ): ResourceCollection {
    const filtered = collection.where({ [resource.idField]: id });
    return resource.softDelete
      ? filtered.where({ deletedAt: null })
      : filtered;
  }

  private applyWhere(
    collection: ResourceCollection,
    resource: AdminResource,
    query: AdminResourceListQueryDto,
  ): ResourceCollection {
    let filtered = collection;
    if (resource.softDelete) {
      filtered = filtered.where({ deletedAt: null });
    }
    if (
      query.userId !== undefined &&
      resource.filterFields.includes('userId')
    ) {
      filtered = filtered.where({ userId: query.userId });
    }
    const search = query.q;
    if (search !== undefined && resource.searchFields.length > 0) {
      const pattern = `%${search}%`;
      filtered = filtered.where((row) =>
        or(
          ...resource.searchFields.flatMap((field) => {
            const column = row[field];
            return column == null ? [] : [column.ilike(pattern)];
          }),
        ),
      );
    }
    return filtered;
  }

  private sortFieldFor(
    resource: AdminResource,
    query: AdminResourceListQueryDto,
  ): string {
    const sortable = adminResourceSortFields(resource);
    const field = query.sort ?? resource.defaultSortField;
    if (!sortable.includes(field)) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: `Cannot sort resource '${resource.key}' by '${field}'`,
      });
    }
    return field;
  }

  /** Drops sensitive columns from an outbound row. */
  private sanitize(resource: AdminResource, row: ResourceRow): ResourceRow {
    if (resource.omitFields.length === 0) return row;
    const omitted = new Set(resource.omitFields);
    return Object.fromEntries(
      Object.entries(row).filter(([key]) => !omitted.has(key)),
    );
  }

  /** Filters an inbound body to the resource's writable allowlist (default deny). */
  private pickWritable(resource: AdminResource, input: ResourceRow): ResourceRow {
    const allowed = new Set(resource.writableFields);
    const omitted = new Set(resource.omitFields);
    const data: ResourceRow = {};
    for (const [key, value] of Object.entries(input)) {
      if (omitted.has(key)) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: `Field '${key}' is not available on the admin data API`,
        });
      }
      if (!allowed.has(key)) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: `Field '${key}' is not writable for resource '${resource.key}'`,
        });
      }
      data[key] = value;
    }
    if (Object.keys(data).length === 0) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Request body must contain at least one writable field',
      });
    }
    return data;
  }

  private assertWritable(resource: AdminResource): void {
    if (resource.readOnly) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: `Resource '${resource.key}' is read-only`,
      });
    }
  }

  private async record(
    actorUserId: string,
    resource: AdminResource,
    action: string,
    row: ResourceRow,
  ): Promise<void> {
    const id = row[resource.idField];
    await unwrapResult(
      this.auditLog.log({
        userId: actorUserId,
        action,
        resourceType: resource.key,
        // Field names only — never values, which may hold user content.
        metadata: { fields: Object.keys(row).sort() },
        ...(typeof id === 'string' ? { resourceId: id } : {}),
      }),
    );
  }

  private async runWrite<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      throw this.translateWriteError(error);
    }
  }

  private translateWriteError(error: unknown): Error {
    if (typeof error === 'object' && error !== null) {
      const code = 'code' in error ? error.code : undefined;
      const sqlState = 'sqlState' in error ? error.sqlState : undefined;
      if (code === '23505' || sqlState === '23505') {
        return new ConflictException({
          code: 'RESOURCE_CONFLICT',
          message: 'A row with these values already exists',
        });
      }
      if (code === 'ORM.MUTATION_ROW_MISSING') {
        return new NotFoundException({
          code: 'RESOURCE_NOT_FOUND',
          message: 'Row not found',
        });
      }
      if (code === '23503' || sqlState === '23503') {
        return new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: 'Related row does not exist',
        });
      }
      const validationCodes = new Set([
        'ORM.ARGUMENT_INVALID',
        'ORM.FIELD_REQUIRED',
        'ORM.FIELD_UNKNOWN',
        'ORM.FIELD_IMMUTABLE',
        'ORM.COLUMN_UNKNOWN',
        'ORM.MUTATION_DATA_MISSING',
        'ORM.WHERE_MISSING',
      ]);
      if (
        (typeof code === 'string' && validationCodes.has(code)) ||
        (typeof sqlState === 'string' && sqlState.startsWith('22'))
      ) {
        return new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: 'Invalid field value for this resource',
        });
      }
    }
    return error instanceof Error
      ? error
      : new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: 'Write failed',
        });
  }
}
