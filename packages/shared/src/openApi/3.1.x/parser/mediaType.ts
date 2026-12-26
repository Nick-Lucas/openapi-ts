import type { OpenAPIV3_1 } from '@hey-api/spec-types';

import type { Context } from '../../../ir/context';
import type { IRMediaType } from '../../../ir/mediaType';
import { isMediaTypeFileLike, mediaTypeToIrMediaType } from '../../../ir/mediaType';

interface Content {
  itemSchema: OpenAPIV3_1.SchemaObject | undefined;
  mediaType: string;
  schema: OpenAPIV3_1.SchemaObject | undefined;
  type: IRMediaType | undefined;
}

type EventDataFragments = ReadonlyArray<OpenAPIV3_1.SchemaObject>;

/**
 * Collects what an event schema says about the `data` field. Each entry is
 * one kind of event, and holds every schema that applies to its `data`.
 */
function eventDataFragments({
  context,
  schema,
  visited,
}: {
  context: Context;
  schema: OpenAPIV3_1.SchemaObject;
  visited: ReadonlySet<string>;
}): ReadonlyArray<EventDataFragments> {
  let events: ReadonlyArray<EventDataFragments> = [[]];
  const combine = (others: ReadonlyArray<EventDataFragments>) => {
    events = events.flatMap((event) => others.map((other) => [...event, ...other]));
  };

  if (schema.$ref && !visited.has(schema.$ref)) {
    combine(
      eventDataFragments({
        context,
        schema: context.resolveRef<OpenAPIV3_1.SchemaObject>(schema.$ref),
        visited: new Set(visited).add(schema.$ref),
      }),
    );
  }

  const data = schema.properties?.data;
  if (typeof data === 'object') {
    combine([[data]]);
  }

  for (const item of schema.allOf ?? []) {
    combine(eventDataFragments({ context, schema: item, visited }));
  }

  for (const items of [schema.anyOf, schema.oneOf]) {
    if (items?.length) {
      combine(items.flatMap((item) => eventDataFragments({ context, schema: item, visited })));
    }
  }

  return events;
}

/**
 * Returns the schema of the values a `text/event-stream` response yields,
 * given the `itemSchema` that describes one parsed event.
 *
 * The stream yields the `data` field of each event. That field is a string,
 * so a `contentSchema` with a JSON `contentMediaType` describes the value
 * after it is parsed, and JSON without a `contentSchema` can be any value.
 * Kinds of event that say nothing about `data` are left out.
 */
function eventStreamItemToSchema({
  context,
  itemSchema,
}: {
  context: Context;
  itemSchema: OpenAPIV3_1.SchemaObject;
}): OpenAPIV3_1.SchemaObject | undefined {
  const schemas = new Map<string, OpenAPIV3_1.SchemaObject>();

  for (const fragments of eventDataFragments({ context, schema: itemSchema, visited: new Set() })) {
    if (!fragments.length) continue;

    const data: OpenAPIV3_1.SchemaObject = {};
    for (const fragment of fragments) {
      const { $ref, ...keywords } = fragment;
      Object.assign(
        data,
        $ref ? context.resolveRef<OpenAPIV3_1.SchemaObject>($ref) : undefined,
        keywords,
      );
    }

    const isJson =
      data.contentMediaType !== undefined &&
      mediaTypeToIrMediaType({ mediaType: data.contentMediaType }) === 'json';
    const schema = isJson ? (data.contentSchema ?? {}) : data;
    schemas.set(JSON.stringify(schema), schema);
  }

  const [schema, ...others] = [...schemas.values()];
  return others.length ? { anyOf: [schema!, ...others] } : schema;
}

export function contentToSchema({
  content,
  context,
}: {
  content: Content;
  context: Context;
}): OpenAPIV3_1.SchemaObject | undefined {
  const { itemSchema, mediaType, schema } = content;

  if (!schema) {
    if (itemSchema && mediaType === 'text/event-stream') {
      return eventStreamItemToSchema({ context, itemSchema });
    }
    if (isMediaTypeFileLike({ mediaType })) {
      return {
        format: 'binary',
        type: 'string',
      };
    }
    return;
  }

  if (schema.type === 'string' && !schema.format && isMediaTypeFileLike({ mediaType })) {
    return {
      ...schema,
      format: 'binary',
    };
  }

  return schema;
}

export function mediaTypeObjects({
  content,
}: {
  content: Record<string, OpenAPIV3_1.MediaTypeObject> | undefined;
}): ReadonlyArray<Content> {
  const objects: Array<Content> = [];

  for (const mediaType in content) {
    objects.push({
      itemSchema: content[mediaType]!.itemSchema,
      mediaType,
      schema: content[mediaType]!.schema,
      type: mediaTypeToIrMediaType({ mediaType }),
    });
  }

  return objects;
}
