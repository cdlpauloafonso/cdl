import type { CollectionMilestone } from './types.js';

/** Régua padrão por tenant (docs/modules/collections.md). */
export const DEFAULT_COLLECTION_MILESTONES: CollectionMilestone[] = [
  {
    code: 'reminder_pre_due_7',
    daysOffset: -7,
    channels: ['email'],
    templateKey: 'reminder_pre_due',
    active: true,
  },
  {
    code: 'reminder_pre_due_3',
    daysOffset: -3,
    channels: ['email'],
    templateKey: 'reminder_pre_due',
    active: true,
  },
  {
    code: 'due_today',
    daysOffset: 0,
    channels: ['email'],
    templateKey: 'due_today',
    active: true,
  },
  {
    code: 'overdue_soft_3',
    daysOffset: 3,
    channels: ['email'],
    templateKey: 'overdue_soft',
    active: true,
  },
  {
    code: 'overdue_7',
    daysOffset: 7,
    channels: ['email'],
    templateKey: 'overdue',
    active: true,
  },
  {
    code: 'overdue_15',
    daysOffset: 15,
    channels: ['email'],
    templateKey: 'overdue',
    active: true,
  },
  {
    code: 'overdue_30',
    daysOffset: 30,
    channels: ['internal'],
    templateKey: 'internal_alert',
    active: true,
  },
];

export function defaultCollectionRule(tenantId: string) {
  return {
    tenantId,
    name: 'Régua padrão CDL',
    milestones: DEFAULT_COLLECTION_MILESTONES,
    maxMessagesPerDay: 200,
    enabled: true,
  };
}
