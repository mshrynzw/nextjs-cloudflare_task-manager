import { z } from "zod";
import {
  membershipRoleSchema,
  paginationSchema,
  projectPrioritySchema,
  projectStatusSchema,
  projectVisibilitySchema,
  taskPrioritySchema,
  taskStatusSchema,
} from "@/lib/api/schemas";
import { areProgressWeightsValid } from "@/lib/project/progress";

const hexColorSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, "Color must be a hex value like #4f7cff");

const httpUrlSchema = z
  .string()
  .url()
  .refine(
    (value) => value.startsWith("http://") || value.startsWith("https://"),
    "URL must use http or https",
  );

export const listProjectsQuerySchema = paginationSchema.extend({
  search: z.string().max(200).optional(),
  status: projectStatusSchema.optional(),
  priority: projectPrioritySchema.optional(),
  sort: z.enum(["updatedAt", "deadline", "name"]).optional(),
  order: z.enum(["asc", "desc"]).optional(),
  scope: z.enum(["mine", "all"]).default("mine"),
});

const progressWeightsSchema = z
  .object({
    backlog: z.number(),
    todo: z.number(),
    in_progress: z.number(),
    review: z.number(),
    done: z.number(),
  })
  .refine(areProgressWeightsValid, {
    message:
      "Progress weights must be between 0 and 1 and non-decreasing by status",
  });

export const createProjectBodySchema = z.object({
  workspaceId: z.string().min(1).optional(),
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).nullable().optional(),
  status: projectStatusSchema.default("planning"),
  priority: projectPrioritySchema.default("medium"),
  color: hexColorSchema.default("#4f7cff"),
  deadline: z.string().optional().nullable(),
  visibility: projectVisibilitySchema.default("workspace"),
  progressWeights: progressWeightsSchema.optional(),
  memberIds: z.array(z.string().min(1).max(64)).max(50).optional(),
});

export const updateProjectBodySchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  status: projectStatusSchema.optional(),
  priority: projectPrioritySchema.optional(),
  color: hexColorSchema.optional(),
  deadline: z.string().nullable().optional(),
  visibility: projectVisibilitySchema.optional(),
  progressWeights: progressWeightsSchema.optional(),
});

export const addMemberBodySchema = z.object({
  userId: z.string().min(1),
  role: membershipRoleSchema.default("member"),
});

export const addWorkspaceMemberBodySchema = z.object({
  email: z
    .string()
    .trim()
    .email()
    .max(320)
    .transform((value) => value.toLowerCase()),
  role: membershipRoleSchema.default("member"),
});

export const updateWorkspaceMemberBodySchema = z.object({
  role: membershipRoleSchema,
});

export const listTasksQuerySchema = z.object({
  status: taskStatusSchema.optional(),
  priority: taskPrioritySchema.optional(),
  assigneeId: z.string().optional(),
  search: z.string().max(200).optional(),
  sort: z.enum(["updatedAt", "dueDate", "position", "title"]).optional(),
  order: z.enum(["asc", "desc"]).optional(),
});

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const createTaskBodySchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).nullable().optional(),
  status: taskStatusSchema.optional(),
  priority: taskPrioritySchema.optional(),
  dueDate: isoDateSchema.optional(),
  firstTask: z
    .object({
      title: z.string().trim().min(1).max(200).optional(),
      assigneeId: z.string().min(1).optional(),
      dueDate: isoDateSchema.optional(),
    })
    .optional(),
});

export const updateTaskBodySchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(5000).nullable().optional(),
  status: taskStatusSchema.optional(),
  priority: taskPrioritySchema.optional(),
  dueDate: isoDateSchema.optional(),
});

export const updateTaskStatusBodySchema = z.object({
  status: taskStatusSchema,
});

export const updateTaskPositionBodySchema = z.object({
  status: taskStatusSchema,
  position: z.number(),
});

export const createCommentBodySchema = z.object({
  content: z.string().trim().min(1).max(5000),
});

export const updateCommentBodySchema = z.object({
  content: z.string().trim().min(1).max(5000),
});

export const createChecklistBodySchema = z.object({
  title: z.string().trim().min(1).max(200),
  assigneeId: z.string().min(1).optional(),
  dueDate: isoDateSchema.optional(),
});

export const updateChecklistBodySchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  completed: z.boolean().optional(),
  position: z.number().optional(),
  assigneeId: z.string().min(1).optional(),
  dueDate: isoDateSchema.optional(),
});

export const updateUserBodySchema = z.object({
  name: z.string().trim().max(100).nullable().optional(),
  username: z.string().trim().max(50).nullable().optional(),
  jobTitle: z.string().trim().max(100).nullable().optional(),
  bio: z.string().trim().max(1000).nullable().optional(),
  website: z
    .union([httpUrlSchema, z.literal("")])
    .nullable()
    .optional()
    .transform((value) => (value === "" ? null : value)),
  image: z
    .union([httpUrlSchema, z.literal("")])
    .nullable()
    .optional()
    .transform((value) => (value === "" ? null : value)),
});

export const changePasswordBodySchema = z.object({
  currentPassword: z.string().min(8).max(128),
  newPassword: z.string().min(8).max(128),
});

export const updateSettingsBodySchema = z.object({
  theme: z.enum(["dark", "light", "system"]).optional(),
  accentColor: z.enum(["violet", "blue", "emerald", "rose"]).optional(),
  density: z.enum(["comfortable", "compact"]).optional(),
  animations: z.boolean().optional(),
  language: z.enum(["ja", "en"]).optional(),
  emailNotifications: z.boolean().optional(),
  inAppNotifications: z.boolean().optional(),
  taskNotifications: z.boolean().optional(),
  mentionNotifications: z.boolean().optional(),
  dueSoonNotifications: z.boolean().optional(),
});
