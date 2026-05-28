# AGENTS.md

## 项目概览
DDL 是一款面向企业微信的手机端截止日期管理应用。老师发布公有DDL（自动推送给全体同学、自动定时提醒），学生自建私有DDL（长按快速创建），每个公有DDL有虎扑式评分和评论区，接入AI助手帮助规划日程。

## 版本技术栈
- **Framework**: Next.js 16 (App Router)
- **Core**: React 19
- **Language**: TypeScript 5
- **UI 组件**: shadcn/ui (基于 Radix UI)
- **Styling**: Tailwind CSS 4
- **Database**: Supabase (PostgreSQL)
- **AI**: coze-coding-dev-sdk (LLMClient streaming)

## 目录结构
```
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── auth/route.ts          # 用户认证 (POST)
│   │   │   ├── classes/               # 班级管理
│   │   │   │   ├── route.ts           # 班级CRUD (GET/POST)
│   │   │   │   └── [id]/route.ts      # 单个班级 (DELETE)
│   │   │   ├── ddl/
│   │   │   │   ├── route.ts           # DDL CRUD (GET/POST)
│   │   │   │   └── [id]/
│   │   │   │       ├── route.ts       # 单个DDL (GET/PUT/DELETE)
│   │   │   │       └── subscribe/route.ts  # 订阅管理 (POST/PUT/DELETE)
│   │   │   ├── comments/route.ts      # 评论系统 (GET/POST)
│   │   │   ├── ratings/route.ts       # 评分系统 (GET/POST)
│   │   │   ├── notifications/route.ts # 通知 (GET/PUT)
│   │   │   ├── alarm/route.ts         # 闹铃检查 (GET)
│   │   │   └── ai/chat/route.ts       # AI对话 (POST, SSE streaming)
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   └── page.tsx                   # 主页面 (手机端四Tab SPA)
│   ├── components/ui/                 # shadcn/ui 组件
│   ├── lib/utils.ts
│   └── storage/database/
│       ├── shared/schema.ts           # Drizzle 表结构
│       └── supabase-client.ts         # Supabase 客户端
├── DESIGN.md                          # 设计规范
└── AGENTS.md
```

## 构建与开发命令
- 开发：`pnpm run dev`（端口5000，支持HMR）
- 构建：`pnpm run build`
- 类型检查：`pnpm ts-check`
- Lint：`pnpm lint`
- 数据库同步：`coze-coding-ai db upgrade`
- 数据库模型生成：`coze-coding-ai db generate-models`

## 数据库表
| 表名 | 说明 | 关键字段 |
|------|------|---------|
| users | 用户 | id, name(unique), email(unique), password(sha256), role(student/teacher), teacher_code(unique), default_reminder_days/hours |
| classes | 班级 | id, name, teacher_id→users, invite_code(unique) |
| class_members | 班级成员 | class_id→classes, user_id→users, UNIQUE(class_id, user_id) |
| ddls | DDL记录 | id, title, course_name, deadline, created_by→users, class_id→classes, priority, is_public, reminder_days/hours_before, attachment_urls |
| ddl_subscriptions | 订阅关系 | ddl_id→ddls, user_id→users, reminder_days_before, reminder_hours_before, is_completed |
| comments | 评论 | ddl_id→ddls, user_id→users, parent_id(嵌套回复) |
| ddl_ratings | 评分(1.0-5.0) | ddl_id→ddls, user_id→users, score(decimal 2,1), UNIQUE(ddl_id, user_id) |
| notifications | 通知 | user_id→users, ddl_id→ddls, type(new_ddl/comment/alarm), is_read |
| push_subscriptions | 推送订阅 | user_id→users, endpoint(unique), p256dh_key, auth_key |

## API 接口清单
| 路径 | 方法 | 功能 |
|------|------|------|
| /api/auth | POST | 登录(action=login,邮箱+密码) / 注册(action=register,姓名+邮箱+密码+角色,允许重名,邮箱唯一,老师自动生成teacher_code) / 重置密码(action=reset-password,邮箱+新密码) |
| /api/classes | GET | 获取班级列表(老师/学生) 或 搜索老师(search=teacher_code) |
| /api/classes | POST | 创建班级(action=create) 或 加入班级(action=join, class_id+invite_code验证) |
| /api/classes/[id] | DELETE | 解散班级(老师) / 退出班级(学生) |
| /api/ddl | GET | 获取DDL列表(type=public/my, sort=newest/deadline/priority, search, class_id) |
| /api/ddl | POST | 创建DDL(is_public区分公有/私有, class_ids数组多选班级) |
| /api/ddl/[id] | GET | 获取单个DDL |
| /api/ddl/[id] | PUT | 更新DDL(仅私有DDL可编辑) |
| /api/ddl/[id] | DELETE | 删除DDL(仅私有DDL可删) |
| /api/ddl/[id]/subscribe | POST | 订阅DDL(含提醒设置) |
| /api/ddl/[id]/subscribe | PUT | 更新订阅(完成/提醒) |
| /api/ddl/[id]/subscribe | DELETE | 取消订阅(仅私有DDL) |
| /api/comments | GET | 获取评论(按ddl_id) |
| /api/comments | POST | 发表评论(支持嵌套回复) |
| /api/ratings | GET | 获取评分(按ddl_id) |
| /api/ratings | POST | 提交/更新评分(1.0-5.0) |
| /api/notifications | GET | 获取通知 |
| /api/notifications | PUT | 标记已读 |
| /api/alarm | GET | 检查到期闹铃(user_id) |
| /api/ai/chat | POST | AI对话(SSE streaming, 基于用户DDL数据) |
| /api/push/subscribe | GET | 获取VAPID公钥 |
| /api/push/subscribe | POST | 保存推送订阅(user_id+subscription) |
| /api/push/subscribe | DELETE | 删除推送订阅(user_id) |
| /api/push/send-alarm | GET | 检查到期闹铃并发送Web Push通知(服务端定时调用) |

## 核心业务逻辑
- 公有DDL：老师发布 → 自动添加到所有学生的"我的DDL" → 不可删除 → 可评论/评分 → 不可修改时间
- 私有DDL：学生自建 → 可修改/删除 → 不可评论/评分 → 长按快速创建
- 过期处理：DDL到达deadline后变黑显示"已结束"，公有DDL评论区可继续发评论
- 闹铃：通过notifications表type=alarm记录，前端轮询检查，触发手机闹铃+企微推送
- Web Push：用户登录时注册Service Worker+订阅推送，服务端每60秒检查到期闹铃并发送推送通知，即使页面关闭也能收到提醒
- 评分：虎扑式1.0-5.0分，每人每DDL一票(upsert)，展示分布柱状图+均分

## 编码规范
- 仅使用 pnpm 管理依赖
- 字段名使用 snake_case
- Supabase 操作必须检查 { data, error }
- delete/update 必须带 filter
- AI 对话默认使用 SSE 流式输出
- 组件使用 'use client' + useEffect + useState 避免 Hydration 错误
- 外键关系名：ddls_created_by_users_id_fk, comments_user_id_users_id_fk 等
