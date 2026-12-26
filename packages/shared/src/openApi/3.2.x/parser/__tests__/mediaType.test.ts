import type { OpenAPIV3_2 } from '@hey-api/spec-types';

import type { Context } from '../../../../ir/context';
import { contentToSchema, mediaTypeObjects } from '../mediaType';

describe('contentToSchema', () => {
  const createContext = (schemas: Record<string, OpenAPIV3_2.SchemaObject>) =>
    ({
      resolveRef: ($ref: string) => schemas[$ref.replace('#/components/schemas/', '')],
    }) as unknown as Context;

  const eventStreamSchema = (
    mediaTypeObject: OpenAPIV3_2.MediaTypeObject,
    schemas: Record<string, OpenAPIV3_2.SchemaObject> = {},
  ) => {
    const [content] = mediaTypeObjects({ content: { 'text/event-stream': mediaTypeObject } });
    return contentToSchema({ content: content!, context: createContext(schemas) });
  };

  it('reads the JSON content schema of the event data', () => {
    const schema = eventStreamSchema({
      itemSchema: {
        properties: {
          data: {
            contentMediaType: 'application/json',
            contentSchema: { type: 'integer' },
            type: 'string',
          },
        },
        type: 'object',
      },
    });

    expect(schema).toEqual({ type: 'integer' });
  });

  it('leaves JSON event data without a content schema untyped', () => {
    const schema = eventStreamSchema({
      itemSchema: {
        properties: {
          data: { contentMediaType: 'application/json', type: 'string' },
        },
        type: 'object',
      },
    });

    expect(schema).toEqual({});
  });

  it('stops at an event schema that refers to itself', () => {
    const schema = eventStreamSchema(
      { itemSchema: { $ref: '#/components/schemas/Event' } },
      {
        Event: {
          oneOf: [
            { $ref: '#/components/schemas/Event' },
            { properties: { data: { type: 'string' } }, type: 'object' },
          ],
        },
      },
    );

    expect(schema).toEqual({ type: 'string' });
  });

  it('ignores itemSchema for other media types', () => {
    const [content] = mediaTypeObjects({
      content: { 'application/jsonl': { itemSchema: { type: 'integer' } } },
    });

    expect(contentToSchema({ content: content!, context: createContext({}) })).toBeUndefined();
  });
});
