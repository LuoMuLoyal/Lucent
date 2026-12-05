import { structToRecord } from './hypergraph-client.js';

/**
 * 传输编码的翻译：proto-loader 交给我们的是 `google.protobuf.Struct` 的**线格式**，
 * 而模型读的是摊平后的对象。这里钉住四种取值形态与两种外层形态。
 */
describe('structToRecord', () => {
  it('flattens string, number, bool and null values', () => {
    const wire = {
      fields: {
        drug: { kind: 'stringValue', stringValue: 'Lepirudin' },
        mass: { kind: 'numberValue', numberValue: 7000.5 },
        approved: { kind: 'boolValue', boolValue: true },
        ended: { kind: 'nullValue', nullValue: 0 },
      },
    };

    expect(structToRecord(wire)).toEqual({
      drug: 'Lepirudin',
      mass: 7000.5,
      approved: true,
      ended: null,
    });
  });

  it('flattens nested structs and lists', () => {
    const wire = {
      fields: {
        inner: {
          kind: 'structValue',
          structValue: {
            fields: { name: { kind: 'stringValue', stringValue: 'x' } },
          },
        },
        list: {
          kind: 'listValue',
          listValue: {
            values: [
              { kind: 'stringValue', stringValue: 'a' },
              { kind: 'numberValue', numberValue: 2 },
            ],
          },
        },
      },
    };

    expect(structToRecord(wire)).toEqual({
      inner: { name: 'x' },
      list: ['a', 2],
    });
  });

  it('passes an already flattened object through unchanged', () => {
    expect(structToRecord({ drug: 'Lepirudin', mass: 7000.5 })).toEqual({
      drug: 'Lepirudin',
      mass: 7000.5,
    });
  });

  it('answers an empty record for a missing value', () => {
    expect(structToRecord(undefined)).toEqual({});
  });
});
