import { pgTable, serial, varchar, text, timestamp, boolean, integer, numeric, jsonb, index } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"

// System health check table - DO NOT DELETE
export const healthCheck = pgTable("health_check", {
  id: serial().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow(),
});

// Users table - supports student and teacher roles
export const users = pgTable(
  "users",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`gen_random_uuid()`),
    name: varchar("name", { length: 128 }).notNull(), // 允许重名
    email: varchar("email", { length: 255 }).notNull().unique(),
    password: text("password").notNull(), // sha256 hashed
    avatar_url: text("avatar_url"),
    role: varchar("role", { length: 20 }).notNull().default("student"), // student | teacher
    teacher_code: varchar("teacher_code", { length: 8 }).unique(), // 老师唯一编号，学生搜索加入
    default_reminder_days: integer("default_reminder_days").default(1),
    default_reminder_hours: integer("default_reminder_hours").default(1),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp("updated_at", { withTimezone: true }),
  },
  (table) => [
    index("users_email_idx").on(table.email),
    index("users_role_idx").on(table.role),
    index("users_teacher_code_idx").on(table.teacher_code),
  ]
);

// DDLs table - supports both public (teacher) and private (student) DDLs
export const ddls = pgTable(
  "ddls",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`gen_random_uuid()`),
    title: varchar("title", { length: 255 }).notNull(),
    description: text("description"),
    course_name: varchar("course_name", { length: 128 }),
    deadline: timestamp("deadline", { withTimezone: true }).notNull(),
    created_by: varchar("created_by", { length: 36 }).notNull().references(() => users.id),
    is_public: boolean("is_public").notNull().default(true), // true=公有(老师发布) false=私有(学生自建)
    is_published: boolean("is_published").notNull().default(true),
    priority: varchar("priority", { length: 20 }).default("normal"), // low | normal | high | urgent
    attachment_urls: jsonb("attachment_urls"), // array of file URLs
    reminder_days_before: integer("reminder_days_before").default(1), // 默认提前天数（兼容旧数据）
    reminder_hours_before: integer("reminder_hours_before").default(1), // 默认提前小时（兼容旧数据）
    reminder_times: jsonb("reminder_times").default(sql`'[]'::jsonb`), // 多个提醒时间点 [{days: number, hours: number}]
    class_id: varchar("class_id", { length: 36 }).references(() => classes.id, { onDelete: "set null" }), // 所属班级(公有DDL)
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp("updated_at", { withTimezone: true }),
  },
  (table) => [
    index("ddls_created_by_idx").on(table.created_by),
    index("ddls_deadline_idx").on(table.deadline),
    index("ddls_course_name_idx").on(table.course_name),
    index("ddls_is_public_idx").on(table.is_public),
    index("ddls_created_at_idx").on(table.created_at),
    index("ddls_class_id_idx").on(table.class_id),
  ]
);

// DDL Subscriptions - links public DDLs to students (auto-created for public DDLs)
export const ddlSubscriptions = pgTable(
  "ddl_subscriptions",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`gen_random_uuid()`),
    ddl_id: varchar("ddl_id", { length: 36 }).notNull().references(() => ddls.id, { onDelete: "cascade" }),
    user_id: varchar("user_id", { length: 36 }).notNull().references(() => users.id, { onDelete: "cascade" }),
    reminder_days_before: integer("reminder_days_before").default(1),
    reminder_hours_before: integer("reminder_hours_before").default(1),
    reminder_times: jsonb("reminder_times").default(sql`'[]'::jsonb`), // 多个提醒时间点 [{days: number, hours: number}]
    is_completed: boolean("is_completed").notNull().default(false),
    completed_at: timestamp("completed_at", { withTimezone: true }),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("ddl_subscriptions_ddl_id_idx").on(table.ddl_id),
    index("ddl_subscriptions_user_id_idx").on(table.user_id),
  ]
);

// Comments table - only for public DDLs
export const comments = pgTable(
  "comments",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`gen_random_uuid()`),
    ddl_id: varchar("ddl_id", { length: 36 }).notNull().references(() => ddls.id, { onDelete: "cascade" }),
    user_id: varchar("user_id", { length: 36 }).notNull().references(() => users.id),
    content: text("content").notNull(),
    parent_id: varchar("parent_id", { length: 36 }),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp("updated_at", { withTimezone: true }),
  },
  (table) => [
    index("comments_ddl_id_idx").on(table.ddl_id),
    index("comments_user_id_idx").on(table.user_id),
    index("comments_parent_id_idx").on(table.parent_id),
    index("comments_created_at_idx").on(table.created_at),
  ]
);

// DDL Ratings - Hupu-style scoring for public DDLs (1.0 - 5.0 with 0.1 precision)
export const ddlRatings = pgTable(
  "ddl_ratings",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`gen_random_uuid()`),
    ddl_id: varchar("ddl_id", { length: 36 }).notNull().references(() => ddls.id, { onDelete: "cascade" }),
    user_id: varchar("user_id", { length: 36 }).notNull().references(() => users.id),
    score: numeric("score", { precision: 2, scale: 1 }).notNull(), // 1.0 - 5.0
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp("updated_at", { withTimezone: true }),
  },
  (table) => [
    index("ddl_ratings_ddl_id_idx").on(table.ddl_id),
    index("ddl_ratings_user_id_idx").on(table.user_id),
  ]
);

// Classes table - teacher creates a class, students join by searching teacher ID
export const classes = pgTable(
  "classes",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`gen_random_uuid()`),
    name: varchar("name", { length: 128 }).notNull(),
    teacher_id: varchar("teacher_id", { length: 36 }).notNull().references(() => users.id, { onDelete: "cascade" }),
    invite_code: varchar("invite_code", { length: 8 }).notNull().unique(), // 6-digit short code for easy sharing
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("classes_teacher_id_idx").on(table.teacher_id),
    index("classes_invite_code_idx").on(table.invite_code),
  ]
);

// Class Members - many-to-many between students and classes
export const classMembers = pgTable(
  "class_members",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`gen_random_uuid()`),
    class_id: varchar("class_id", { length: 36 }).notNull().references(() => classes.id, { onDelete: "cascade" }),
    user_id: varchar("user_id", { length: 36 }).notNull().references(() => users.id, { onDelete: "cascade" }),
    joined_at: timestamp("joined_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("class_members_class_id_idx").on(table.class_id),
    index("class_members_user_id_idx").on(table.user_id),
  ]
);

// Notifications table
export const notifications = pgTable(
  "notifications",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`gen_random_uuid()`),
    user_id: varchar("user_id", { length: 36 }).notNull().references(() => users.id, { onDelete: "cascade" }),
    ddl_id: varchar("ddl_id", { length: 36 }).notNull().references(() => ddls.id, { onDelete: "cascade" }),
    type: varchar("type", { length: 30 }).notNull(), // reminder | new_ddl | comment | alarm
    message: text("message").notNull(),
    is_read: boolean("is_read").notNull().default(false),
    trigger_at: timestamp("trigger_at", { withTimezone: true }), // when the alarm should fire
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("notifications_user_id_idx").on(table.user_id),
    index("notifications_ddl_id_idx").on(table.ddl_id),
    index("notifications_is_read_idx").on(table.is_read),
    index("notifications_trigger_at_idx").on(table.trigger_at),
  ]
);

// Push Subscriptions - Web Push notification subscriptions
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: varchar("id", { length: 36 }).primaryKey().default(sql`gen_random_uuid()`),
    user_id: varchar("user_id", { length: 36 }).notNull().references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh_key: text("p256dh_key").notNull(),
    auth_key: text("auth_key").notNull(),
    user_agent: text("user_agent"),
    created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp("updated_at", { withTimezone: true }),
  },
  (table) => [
    index("push_subscriptions_user_id_idx").on(table.user_id),
  ]
);
