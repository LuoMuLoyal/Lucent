import {
  parseAmapRegeoResponse,
  parseAmapReportTime,
  parseAmapWeatherResponse,
} from './amap-weather.js';

describe('amap-weather parsers', () => {
  describe('parseAmapRegeoResponse', () => {
    it('reads adcode and city from a successful response', () => {
      expect(
        parseAmapRegeoResponse({
          status: '1',
          regeocode: {
            addressComponent: { adcode: '310000', city: '上海市' },
          },
        }),
      ).toEqual({ adcode: '310000', city: '上海市' });
    });

    it('falls back to province when city is an empty array/string', () => {
      expect(
        parseAmapRegeoResponse({
          status: '1',
          regeocode: {
            addressComponent: {
              adcode: '110000',
              city: [],
              province: '北京市',
            },
          },
        }),
      ).toEqual({ adcode: '110000', city: '北京市' });
    });

    it('rejects failed or malformed responses', () => {
      expect(parseAmapRegeoResponse(null)).toBeNull();
      expect(parseAmapRegeoResponse({ status: '0' })).toBeNull();
      expect(
        parseAmapRegeoResponse({
          status: '1',
          regeocode: { addressComponent: { adcode: '' } },
        }),
      ).toBeNull();
      expect(parseAmapRegeoResponse({ status: '1', regeocode: [] })).toBeNull();
    });
  });

  describe('parseAmapWeatherResponse', () => {
    it('reads live temperature, humidity and city', () => {
      expect(
        parseAmapWeatherResponse({
          status: '1',
          lives: [
            {
              city: '上海市',
              temperature: '18',
              humidity: '72',
              reporttime: '2026-12-19 13:00:00',
            },
          ],
        }),
      ).toEqual({
        temperatureCelsius: 18,
        humidityPercent: 72,
        city: '上海市',
        updatedAt: '2026-12-19T05:00:00.000Z',
      });
    });

    it('prefers numeric float fields when present', () => {
      expect(
        parseAmapWeatherResponse(
          {
            status: 1,
            lives: [
              {
                temperature: '18',
                temperature_float: '18.6',
                humidity: '72',
                humidity_float: '71.5',
              },
            ],
          },
          'Hangzhou',
        ),
      ).toEqual({
        temperatureCelsius: 18.6,
        humidityPercent: 71.5,
        city: 'Hangzhou',
        updatedAt: null,
      });
    });

    it('rejects missing, out-of-range or failed observations', () => {
      expect(parseAmapWeatherResponse({ status: '0' })).toBeNull();
      expect(parseAmapWeatherResponse({ status: '1', lives: [] })).toBeNull();
      expect(
        parseAmapWeatherResponse({
          status: '1',
          lives: [{ temperature: '999', humidity: '50' }],
        }),
      ).toBeNull();
      expect(
        parseAmapWeatherResponse({
          status: '1',
          lives: [{ temperature: '20', humidity: '120' }],
        }),
      ).toBeNull();
    });
  });

  describe('parseAmapReportTime', () => {
    it('converts Beijing local time to UTC ISO-8601', () => {
      expect(parseAmapReportTime('2026-12-19 13:00:00')).toBe(
        '2026-12-19T05:00:00.000Z',
      );
      expect(parseAmapReportTime('2026-01-01 03:00:00')).toBe(
        '2025-12-31T19:00:00.000Z',
      );
    });

    it('returns null for malformed timestamps', () => {
      expect(parseAmapReportTime('')).toBeNull();
      expect(parseAmapReportTime('2026-12-19')).toBeNull();
      expect(parseAmapReportTime(null)).toBeNull();
    });
  });
});
