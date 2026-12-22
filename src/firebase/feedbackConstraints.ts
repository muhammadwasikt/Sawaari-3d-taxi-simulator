export type FeedbackCategory = 'bug' | 'suggestion' | 'general';

export const FEEDBACK_CONSTRAINTS = {
  categories: ['bug', 'suggestion', 'general'] as const,
  ratingMin: 1,
  ratingMax: 5,
  messageMinLength: 5,
  messageMaxLength: 1000,
  idMaxLength: 64,
  idPattern: /^[a-zA-Z0-9_-]+$/,
} as const;
