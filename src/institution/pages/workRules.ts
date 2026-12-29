import type { OperationType } from '@/ops/domain/types';
/** Mirrors the server's list, only to warn before sending. */
export const PHOTO_REQUIRED: readonly OperationType[] = ['cleanup', 'lamp_replacement', 'pole_replacement', 'repair', 'installation', 'pruning', 'planting', 'maintenance', 'container_repair'];
