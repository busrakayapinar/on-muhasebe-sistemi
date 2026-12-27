import type { DueBucket, ReportIntentOf } from '@on-muhasebe/shared';
import { DEFAULT_HORIZON, type DueHorizon } from '../due.service';

type DueIntent = ReportIntentOf<'GET_UPCOMING_PAYABLES_RECEIVABLES'>;

export const DUE_BUCKETS_OF: Record<'RECEIVABLE' | 'PAYABLE', DueBucket[]> = {
  RECEIVABLE: ['OVERDUE_RECEIVABLE', 'SOON_RECEIVABLE', 'CHEQUE_INCOMING'],
  PAYABLE: ['OVERDUE_PAYABLE', 'SOON_PAYABLE', 'CHEQUE_OUTGOING'],
};
export const dueSides = ({ direction }: DueIntent): readonly ('RECEIVABLE' | 'PAYABLE')[] =>
  direction === 'BOTH' ? ['RECEIVABLE', 'PAYABLE'] : [direction];
export const dueHorizon = ({ days }: DueIntent): DueHorizon =>
  days === null ? DEFAULT_HORIZON : { documents: days, cheques: days };
