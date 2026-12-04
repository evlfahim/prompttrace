import { z } from 'zod';

export const FAILURE_REASONS = [
  'timeout',
  'rate-limit',
  'parse-error',
  'budget-exceeded',
  'tool-error',
  'model-error',
  'unknown',
] as const;

export const FailureReasonSchema = z.enum(FAILURE_REASONS);
export type FailureReason = z.infer<typeof FailureReasonSchema>;

export const ToolCallSchema = z.object({
  name: z.string().min(1),
  input: z.unknown().optional(),
  output: z.unknown().optional(),
  latencyMs: z.number().nonnegative().optional(),
  error: z.string().optional(),
});
export type ToolCall = z.infer<typeof ToolCallSchema>;

export const ModelParamsSchema = z.object({
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().positive().optional(),
  topP: z.number().min(0).max(1).optional(),
  stop: z.array(z.string()).optional(),
  seed: z.number().int().optional(),
}).passthrough();
export type ModelParams = z.infer<typeof ModelParamsSchema>;

export const TokenUsageSchema = z.object({
  prompt: z.number().int().nonnegative(),
  completion: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});
export type TokenUsage = z.infer<typeof TokenUsageSchema>;

export const TraceSchema = z.object({
  id: z.string().min(1),
  prompt: z.string(),
  model: z.string().min(1),
  params: ModelParamsSchema.default({}),
  tools: z.array(ToolCallSchema).default([]),
  output: z.string().nullable().default(null),
  tokens: TokenUsageSchema.nullable().default(null),
  cost: z.number().nonnegative().nullable().default(null),
  latencyMs: z.number().nonnegative().nullable().default(null),
  failureReason: FailureReasonSchema.nullable().default(null),
  failureDetail: z.string().nullable().default(null),
  tags: z.array(z.string()).default([]),
  project: z.string().nullable().default(null),
  promptVersion: z.string().nullable().default(null),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type Trace = z.infer<typeof TraceSchema>;

export const NewTraceSchema = TraceSchema.omit({ id: true, createdAt: true, updatedAt: true }).extend({
  id: z.string().min(1).optional(),
  createdAt: z.string().datetime({ offset: true }).optional(),
  updatedAt: z.string().datetime({ offset: true }).optional(),
});
export type NewTrace = z.infer<typeof NewTraceSchema>;

export function parseTrace(input: unknown): Trace {
  return TraceSchema.parse(input);
}

export function safeParseTrace(input: unknown) {
  return TraceSchema.safeParse(input);
}
