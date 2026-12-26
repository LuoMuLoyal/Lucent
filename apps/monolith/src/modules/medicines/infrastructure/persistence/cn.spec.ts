import type { DeepMocked } from '../../../../common/types/deep-mocked.js';

import type { CnMedicineDetail } from '../../application/ports/knowledge-view.js';
import { CnMedicinesService } from './cn.js';
import type { PrismaService } from '../../../../prisma/index.js';

function buildCollection() {
  const collection = {
    where: vi.fn(),
    include: vi.fn(),
    orderBy: vi.fn(),
    offset: vi.fn(),
    limit: vi.fn(),
    first: vi.fn(),
    all: vi.fn(),
    aggregate: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.include.mockReturnValue(collection);
  collection.orderBy.mockReturnValue(collection);
  collection.offset.mockReturnValue(collection);
  collection.limit.mockReturnValue(collection);
  collection.first.mockResolvedValue(null);
  collection.all.mockResolvedValue([]);
  collection.aggregate.mockResolvedValue({ n: 0 });
  return collection;
}

describe('CnMedicinesService', () => {
  let service: CnMedicinesService;
  let products: ReturnType<typeof buildCollection>;
  let prisma: DeepMocked<PrismaService>;

  beforeEach(() => {
    products = buildCollection();
    prisma = {
      orm: { CnMedicineProduct: products },
    } as unknown as DeepMocked<PrismaService>;

    service = new CnMedicinesService(prisma);
  });

  function makeRow(overrides: Record<string, unknown> = {}) {
    return {
      id: 'med-1',
      name: '阿司匹林',
      brandName: 'Bayprus',
      approvalNumber: 'H12345678',
      manufacturer: 'Bayer',
      packageSpec: '100片/瓶',
      drugType: '化学药品',
      mainCategory: '镇痛药',
      subcategory: '解热镇痛',
      barcode: '6900000000001',
      nationalDrugCode: 'H12345678',
      searchText: '阿司匹林 拜耳',
      imageUrl: 'https://example.com/img.jpg',
      sourceUrl: 'https://example.com/source',
      overdose: null,
      ...overrides,
    };
  }

  function makeLeaflet(overrides: Record<string, unknown> = {}) {
    return {
      id: 'leaf-1',
      instructionId: 'YAOZS-000001',
      sourceRow: 2,
      sourceUrl: 'https://example.com/leaflet',
      genericName: '阿司匹林',
      brandName: 'Bayprus',
      approvalText: '国药准字H12345678',
      approvalCodes: ['H12345678'],
      category: '化学药品',
      manufacturer: 'Bayer',
      manufacturerClean: 'Bayer',
      regulatoryClass: '处方药',
      relatedDiseases: null,
      appearance: '白色片剂',
      ingredients: '阿司匹林',
      indications: '用于镇痛',
      packageSpec: '100片/瓶',
      adverseReactions: '胃肠道不适',
      dosage: '口服',
      contraindications: '对本品过敏者禁用',
      precautions: '孕妇慎用',
      pregnancyLactation: null,
      pediatricUse: null,
      geriatricUse: null,
      drugInteractions: null,
      pharmacologyToxicology: null,
      pharmacokinetics: null,
      storage: '密封保存',
      validityPeriod: '36个月',
      ...overrides,
    };
  }

  describe('search', () => {
    it('returns paginated search results', async () => {
      products.all.mockResolvedValue([makeRow()]);
      products.aggregate.mockResolvedValue({ n: 1 });

      const result = await service.search({
        q: '阿司匹林',
        page: 1,
        pageSize: 20,
      });

      expect(result.items).toHaveLength(1);
      expect(result.items[0]!.id).toBe('med-1');
      expect(result.items[0]!.source).toBe('cn');
      expect(result.items[0]!.name).toBe('阿司匹林');
      expect(result.pagination).toBeDefined();
      expect(result.pagination.total).toBe(1);
    });

    it('reports only business keys in matchedBy, never searchText', async () => {
      products.all.mockResolvedValue([makeRow()]);
      products.aggregate.mockResolvedValue({ n: 1 });

      const result = await service.search({
        q: '阿司匹林',
        page: 1,
        pageSize: 10,
      });

      expect(result.items[0]!.matchedBy).toEqual(['name']);
      expect(result.items[0]!.matchedBy).not.toContain('searchText');
    });

    it('builds a callback filter for a non-empty query', async () => {
      await service.search({ q: 'aspirin', page: 1, pageSize: 10 });

      expect(products.where).toHaveBeenCalledWith(expect.any(Function));
    });

    it('tries exact identifier equality first for pure-digit queries', async () => {
      products.all.mockResolvedValue([makeRow({ barcode: '6900000000001' })]);
      products.aggregate.mockResolvedValue({ n: 1 });

      const result = await service.search({
        q: '6900000000001',
        page: 1,
        pageSize: 10,
      });

      expect(result.items[0]!.matchedBy).toContain('barcode');
      expect(products.where).toHaveBeenCalledWith(expect.any(Function));
      expect(products.aggregate).toHaveBeenCalledTimes(1);
    });

    it('falls back to substring discovery when a pure-digit query has no exact identifier', async () => {
      products.all
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([makeRow({ name: '999 感冒灵' })]);
      products.aggregate
        .mockResolvedValueOnce({ n: 0 })
        .mockResolvedValueOnce({ n: 1 });

      const result = await service.search({
        q: '999',
        page: 1,
        pageSize: 10,
      });

      expect(result.items[0]!.name).toBe('999 感冒灵');
      expect(products.all).toHaveBeenCalledTimes(2);
      expect(products.where).toHaveBeenCalledTimes(2);
    });

    it('skips the filter for an empty query', async () => {
      await service.search({ q: '', page: 1, pageSize: 10 });

      expect(products.where).not.toHaveBeenCalled();
    });

    it('calculates offset correctly for pagination', async () => {
      await service.search({ q: 'test', page: 3, pageSize: 20 });

      expect(products.offset).toHaveBeenCalledWith(40);
      expect(products.limit).toHaveBeenCalledWith(20);
    });
  });

  describe('getDetail', () => {
    it('returns null when medicine not found', async () => {
      const result = await service.getDetail('nonexistent');
      expect(result).toBeNull();
    });

    it('returns detail with cn source', async () => {
      products.first.mockResolvedValue({
        ...makeRow(),
        leafletLinks: [{ leaflet: makeLeaflet() }],
      });

      const result = await service.getDetail('med-1');

      expect(result).not.toBeNull();
      expect(result!.id).toBe('med-1');
      expect(result!.source).toBe('cn');
      expect(result!.name).toBe('阿司匹林');
      expect(result!.detail['kind']).toBe('cnProduct');
      const detail = result!.detail as CnMedicineDetail;
      expect(detail.ingredients).toBe('阿司匹林');
      expect(detail.properties).toBe('白色片剂');
      expect(detail.indications).toBe('用于镇痛');
      expect(detail.storage).toBe('密封保存');
    });
  });

  describe('getSequences', () => {
    it('returns an empty sequence set for any CN product', async () => {
      const result = await service.getSequences('med-1');

      expect(result).toEqual({
        id: 'med-1',
        source: 'cn',
        drug: [],
        targets: [],
      });
    });
  });
});
