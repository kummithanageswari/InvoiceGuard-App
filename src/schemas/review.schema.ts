import { z } from 'zod';
import {
  DISCREPANCY_CLASSIFICATIONS,
  REVIEW_ACTIONS,
} from '@/types/invoice.types';
import { invoiceCorrectionPatchSchema } from '@/schemas/invoice.schema';

export const reviewRequestSchema = z
  .object({
    action: z.enum(REVIEW_ACTIONS),
    discrepancyClassification: z.enum(DISCREPANCY_CLASSIFICATIONS).nullable().optional(),
    correctedData: invoiceCorrectionPatchSchema.optional(),
    reviewNotes: z.string().trim().max(2000).nullable().optional(),
    confirmVerification: z.boolean().optional(),
    expectedUpdatedAt: z.string().datetime().optional(),
    expectedVersion: z.number().int().positive().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.action === 'confirm') {
      if (data.confirmVerification !== true) {
        ctx.addIssue({
          code: 'custom',
          path: ['confirmVerification'],
          message:
            'Explicit human confirmation (confirmVerification: true) is required to confirm an invoice.',
        });
      }
      if (!data.expectedUpdatedAt && data.expectedVersion === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['expectedUpdatedAt'],
          message:
            'Confirmation requires expectedUpdatedAt or expectedVersion to prevent stale or concurrent updates.',
        });
      }
    }
  });

export type ReviewRequestInput = z.infer<typeof reviewRequestSchema>;
