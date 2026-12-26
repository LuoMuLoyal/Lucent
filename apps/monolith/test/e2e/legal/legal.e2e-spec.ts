import request from 'supertest';
import { all } from '@prisma/orm-postgres/orm-client';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';

import { createTestApp, expectData } from '../../helpers/e2e-helpers.js';
import type { E2eTestContext, E2eApp } from '../../helpers/e2e-helpers.js';

const BASE_PATH = '/api/v1/legal';

// Cache keys mirror LegalService prefix + resolved language
// (LegalService.resolveLang produces only 'zh' or 'en'). Earlier e2e
// suites (e.g. contract) may have populated the 1-hour list/detail cache with
// the migration-seeded documents, so this suite must invalidate it before
// asserting on its own inserted rows.
const CACHE_KEY_PREFIX = 'legal:';
const CACHE_LANGS = ['zh', 'en'];

interface ListItem {
  docType: string;
  title: string;
  updatedAt: string;
}

interface ListData {
  items: ListItem[];
  updatedAt: string;
}

interface DetailData {
  docType: string;
  title: string;
  content: string;
  updatedAt: string;
}

describe('Legal Documents API (e2e)', () => {
  let ctx: E2eTestContext;
  let app: E2eApp;

  const testDocs = [
    {
      docType: 'terms',
      titleZh: '用户协议',
      titleEn: 'Terms of Service',
      contentZh: '# 用户协议\n\n请仔细阅读。',
      contentEn: '# Terms of Service\n\nPlease read carefully.',
      isActive: true,
    },
    {
      docType: 'privacy',
      titleZh: '隐私政策',
      titleEn: 'Privacy Policy',
      contentZh: '# 隐私政策\n\n我们保护您的隐私。',
      contentEn: '# Privacy Policy\n\nWe protect your privacy.',
      isActive: true,
    },
    {
      docType: 'disclaimer',
      titleZh: '医疗免责声明',
      titleEn: 'Medical Disclaimer',
      contentZh: '# 医疗免责声明',
      contentEn: '# Medical Disclaimer',
      isActive: false,
    },
  ];

  beforeAll(async () => {
    ctx = await createTestApp();
    app = ctx.app;

    // Invalidate cached list/detail entries from earlier suites, otherwise a
    // 1-hour cache hit returns the migration-seeded rows instead of the rows
    // this suite inserts below.
    const cache = app.get<Cache>(CACHE_MANAGER);
    for (const lang of CACHE_LANGS) {
      await cache.del(`${CACHE_KEY_PREFIX}list:${lang}`);
      await cache.del(`${CACHE_KEY_PREFIX}detail:terms:${lang}`);
      await cache.del(`${CACHE_KEY_PREFIX}detail:privacy:${lang}`);
      await cache.del(`${CACHE_KEY_PREFIX}detail:disclaimer:${lang}`);
    }

    // Clean up any existing legal documents and insert test data
    await ctx.prisma.orm.LegalDocument.where(all()).deleteAndCount();
    for (const doc of testDocs) {
      await ctx.prisma.orm.LegalDocument.create(doc);
    }
  });

  afterAll(async () => {
    await ctx.prisma.orm.LegalDocument.where(all()).deleteAndCount();
    await app.close();
  });

  describe('GET /api/v1/legal', () => {
    it('should return active documents with Chinese titles by default', async () => {
      const response = await request(app.getHttpServer())
        .get(BASE_PATH)
        .expect(200);

      const data = expectData(response.body as ListData);
      expect(data.items).toHaveLength(2);
      const docTypes = data.items.map((i) => i.docType).sort();
      expect(docTypes).toEqual(['privacy', 'terms']);
      const termsItem = data.items.find((i) => i.docType === 'terms')!;
      expect(termsItem.title).toBe('用户协议');
    });

    it('should return active documents with English titles when lang=en', async () => {
      const response = await request(app.getHttpServer())
        .get(`${BASE_PATH}?lang=en`)
        .expect(200);

      const data = expectData(response.body as ListData);
      expect(data.items).toHaveLength(2);
      const termsItem = data.items.find((i) => i.docType === 'terms')!;
      expect(termsItem.title).toBe('Terms of Service');
    });

    it('should not include inactive documents', async () => {
      const response = await request(app.getHttpServer())
        .get(BASE_PATH)
        .expect(200);

      const data = expectData(response.body as ListData);
      expect(
        data.items.find((i) => i.docType === 'disclaimer'),
      ).toBeUndefined();
    });

    it('should return updatedAt timestamp', async () => {
      const response = await request(app.getHttpServer())
        .get(BASE_PATH)
        .expect(200);

      const data = expectData(response.body as ListData);
      expect(data.updatedAt).toBeTruthy();
    });

    it('should reject invalid lang parameter', async () => {
      const res = await request(app.getHttpServer())
        .get(`${BASE_PATH}?lang=fr`)
        .expect(400);
      expect((res.body as { code?: string }).code).toBe('VALIDATION_FAILED');
    });

    it('should reject unknown query keys (strict schema)', async () => {
      const res = await request(app.getHttpServer())
        .get(`${BASE_PATH}?lang=en&unknown=1`)
        .expect(400);
      expect((res.body as { code?: string }).code).toBe('VALIDATION_FAILED');
    });
  });

  describe('GET /api/v1/legal/:docType', () => {
    it('should return Chinese content by default', async () => {
      const response = await request(app.getHttpServer())
        .get(`${BASE_PATH}/terms`)
        .expect(200);

      const data = expectData(response.body as DetailData);
      expect(data.docType).toBe('terms');
      expect(data.title).toBe('用户协议');
      expect(data.content).toContain('用户协议');
      expect(data.updatedAt).toBeTruthy();
    });

    it('should return English content when lang=en', async () => {
      const response = await request(app.getHttpServer())
        .get(`${BASE_PATH}/terms?lang=en`)
        .expect(200);

      const data = expectData(response.body as DetailData);
      expect(data.title).toBe('Terms of Service');
      expect(data.content).toContain('Terms of Service');
    });

    it('should return 404 for unknown docType', async () => {
      await request(app.getHttpServer())
        .get(`${BASE_PATH}/nonexistent`)
        .expect(404);
    });

    it('should return 404 for inactive documents', async () => {
      await request(app.getHttpServer())
        .get(`${BASE_PATH}/disclaimer`)
        .expect(404);
    });
  });
});
