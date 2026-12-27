import type { OcrStatus } from '@on-muhasebe/shared';
import { sql } from 'drizzle-orm';
import { ocrExtractions } from '../../infrastructure/database/schema';

/** Bu sürede sonuç gelmezse worker çökmüş sayılır ve belge elle incelemeye açılır. */
const OCR_TIMEOUT_MINUTES = 5;

/**
 * Süre aşımı ayrı bir temizlik işine bırakılmaz, okurken hesaplanır: worker, kuyruk veya API
 * çökse bile belge kendiliğinden elle inceleme kuyruğunda görünür.
 */
export const displayStatus = sql<OcrStatus>`CASE
  WHEN ${ocrExtractions.status} = 'QUEUED'
    AND ${ocrExtractions.queuedAt} < now() - make_interval(mins => ${OCR_TIMEOUT_MINUTES}::int)
  THEN 'MANUAL' ELSE ${ocrExtractions.status} END`;
