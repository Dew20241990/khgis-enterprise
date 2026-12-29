import { describe, expect, it } from 'vitest';
import { translate, type TranslationKey } from '@/i18n/translations';
import { OPS_ERROR_CODES } from '../core/errors';
import { REGISTRY } from '../domain/fields';
import * as T from '../domain/types';

/** Every stored code must have a label in the three languages, otherwise a raw code would reach the screen. */
const groups: Record<string, readonly string[]> = {
  activity: T.ORDER_ACTIVITIES, gpsStatus: T.GPS_STATUSES, pointType: T.POINT_TYPES, containerStatus: T.CONTAINER_STATUSES, tourStatus: T.TOUR_STATUSES,
  orderStatus: T.ORDER_STATUSES, targetType: T.TARGET_TYPES, locationSource: T.LOCATION_SOURCES, entity: T.COLLECTION_NAMES, opType: Object.values(T.OPERATION_TYPES).flat(),
};
for (const spec of Object.values(REGISTRY)) for (const f of spec.fields) if ('enumName' in f && f.enumName) groups[f.enumName] = f.options!;
const keys = [...Object.entries(groups).flatMap(([g, codes]) => codes.map((c) => `oe.${g}.${c}`)), ...OPS_ERROR_CODES.map((c) => `oerr.${c}`)];

describe('labels of stored codes', () => {
  it.each(['ar', 'fr', 'en'] as const)('are complete in %s', (locale) => {
    expect(keys.filter((k) => translate(locale, k as TranslationKey) === k)).toEqual([]);
  });
});
