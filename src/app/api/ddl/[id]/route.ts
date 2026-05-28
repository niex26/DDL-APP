import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/storage/database/supabase-client';

// Helper: calculate trigger_at from reminder_time entry
function calcTriggerAt(deadlineDate: Date, rt: { months?: number; weeks?: number; days?: number; hours?: number; exact_time?: string }): Date {
  if (rt.exact_time) {
    return new Date(rt.exact_time);
  }
  const months = rt.months || 0;
  const weeks = rt.weeks || 0;
  const days = rt.days || 0;
  const hours = rt.hours || 0;
  return new Date(deadlineDate.getTime() - (months * 30 * 24 * 60 * 60 + weeks * 7 * 24 * 60 * 60 + days * 24 * 60 * 60 + hours * 60 * 60) * 1000);
}

// Helper: generate alarm message
function alarmMessage(title: string, rt: { months?: number; weeks?: number; days?: number; hours?: number; exact_time?: string }): string {
  const months = rt.months || 0;
  const weeks = rt.weeks || 0;
  const days = rt.days || 0;
  const hours = rt.hours || 0;
  const parts: string[] = [];
  if (months > 0) parts.push(`${months} 个月`);
  if (weeks > 0) parts.push(`${weeks} 周`);
  if (days > 0) parts.push(`${days} 天`);
  if (hours > 0) parts.push(`${hours} 小时`);
  if (parts.length > 0) return `DDL提醒: "${title}" 将在 ${parts.join(' ')}后到期！`;
  return `DDL提醒: "${title}" 即将到期！`;
}

// GET /api/ddl/[id] - 获取单个DDL详情
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    const { data, error } = await supabase
      .from('ddls')
      .select('*, users!ddls_created_by_users_id_fk(name, role, avatar_url), classes(id, name)')
      .eq('id', id)
      .single();

    if (error) {
      return NextResponse.json({ error: 'DDL不存在' }, { status: 404 });
    }

    // Get rating statistics
    const { data: ratings } = await supabase
      .from('ddl_ratings')
      .select('score')
      .eq('ddl_id', id);

    let ratingInfo = { avg: 0, count: 0, distribution: { '5': 0, '4': 0, '3': 0, '2': 0, '1': 0 } };
    if (ratings && ratings.length > 0) {
      let sum = 0;
      for (const r of ratings) {
        sum += parseFloat(r.score);
        const bucket = Math.floor(parseFloat(r.score)).toString();
        if (bucket in ratingInfo.distribution) {
          ratingInfo.distribution[bucket as keyof typeof ratingInfo.distribution]++;
        }
      }
      ratingInfo.avg = Math.round((sum / ratings.length) * 10) / 10;
      ratingInfo.count = ratings.length;
    }

    // Get comment count
    const { count: commentCount } = await supabase
      .from('comments')
      .select('*', { count: 'exact', head: true })
      .eq('ddl_id', id);

    return NextResponse.json({
      ddl: data,
      rating_info: ratingInfo,
      comment_count: commentCount || 0,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    return NextResponse.json({ error: '获取DDL失败: ' + message }, { status: 500 });
  }
}

// PUT /api/ddl/[id] - 更新DDL
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const { title, description, course_name, deadline, priority, attachment_urls, reminder_days_before, reminder_hours_before, reminder_times, updated_by } = body;

    // Check if DDL exists
    const { data: existingDdl, error: fetchError } = await supabase
      .from('ddls')
      .select('*, classes(id, name)')
      .eq('id', id)
      .single();

    if (fetchError || !existingDdl) {
      return NextResponse.json({ error: 'DDL不存在' }, { status: 404 });
    }

    // Verify updater exists
    if (updated_by) {
      const { data: updaterCheck } = await supabase
        .from('users')
        .select('id')
        .eq('id', updated_by)
        .single();
      if (!updaterCheck) {
        return NextResponse.json({ error: '用户不存在，请重新登录', code: 'USER_NOT_FOUND' }, { status: 401 });
      }
    }

    // Public DDL: only creator (teacher) can edit description, priority, attachment, deadline, reminder_times
    // Private DDL: creator can edit all fields
    if (existingDdl.is_public) {
      // Verify the updater is the creator AND is a teacher
      if (updated_by !== existingDdl.created_by) {
        return NextResponse.json({ error: '只有发布者可以修改公有DDL' }, { status: 403 });
      }
      const { data: updater, error: userError } = await supabase
        .from('users')
        .select('role')
        .eq('id', updated_by)
        .single();
      if (userError || !updater || updater.role !== 'teacher') {
        return NextResponse.json({ error: '只有老师可以修改公有DDL' }, { status: 403 });
      }
      // 截止时间必须晚于当前时间
      if (deadline !== undefined) {
        const deadlineDate = new Date(deadline);
        const minDeadline = new Date(Date.now() + 60 * 1000);
        if (deadlineDate <= minDeadline) {
          return NextResponse.json({ error: '截止时间必须晚于当前时间' }, { status: 400 });
        }
      }
    } else {
      // Private DDL: only creator can edit
      if (updated_by !== existingDdl.created_by) {
        return NextResponse.json({ error: '只有创建者可以修改私有DDL' }, { status: 403 });
      }
      // 截止时间必须晚于当前时间
      if (deadline !== undefined) {
        const deadlineDate = new Date(deadline);
        const minDeadline = new Date(Date.now() + 60 * 1000);
        if (deadlineDate <= minDeadline) {
          return NextResponse.json({ error: '截止时间必须晚于当前时间' }, { status: 400 });
        }
      }
    }

    // 验证提醒时间：仅当deadline或reminder_times被修改时校验
    if (deadline !== undefined || reminder_times !== undefined) {
      const effectiveDeadline = deadline || existingDdl.deadline;
      const effectiveReminderTimes = reminder_times && Array.isArray(reminder_times) && reminder_times.length > 0
        ? reminder_times
        : existingDdl.reminder_times || [];
      const now = Date.now();
      for (const rt of effectiveReminderTimes) {
        if ((rt.days || 0) < 0 || (rt.weeks || 0) < 0 || (rt.months || 0) < 0 || (rt.hours || 0) < 0 || (rt.hours || 0) > 23) {
          return NextResponse.json({ error: '提醒时间格式错误（小时0-23）' }, { status: 400 });
        }
        const triggerAt = calcTriggerAt(new Date(effectiveDeadline), rt);
        if (triggerAt.getTime() <= now + 60 * 1000) {
          return NextResponse.json({ error: '提醒时间必须晚于当前时间至少1分钟，请调整提醒设置或截止时间' }, { status: 400 });
        }
      }
      // 校验提醒时间之间至少间隔1分钟
      if (effectiveReminderTimes.length > 1) {
        const triggerMs = effectiveReminderTimes.map((rt: { months?: number; weeks?: number; days?: number; hours?: number }) => calcTriggerAt(new Date(effectiveDeadline), rt).getTime()).sort((a: number, b: number) => a - b);
        for (let i = 1; i < triggerMs.length; i++) {
          if (triggerMs[i] - triggerMs[i - 1] < 60 * 1000) {
            return NextResponse.json({ error: '提醒时间之间至少间隔1分钟，请调整提醒设置' }, { status: 400 });
          }
        }
      }
    }

    const updateData: Record<string, unknown> = { updated_at: new Date().toISOString() };
    // Public DDL: allow title, description, priority, attachment_urls, course_name, deadline, reminder_times
    if (existingDdl.is_public) {
      if (title !== undefined) updateData.title = title;
      if (description !== undefined) updateData.description = description;
      if (priority !== undefined) updateData.priority = priority;
      if (attachment_urls !== undefined) updateData.attachment_urls = attachment_urls;
      if (course_name !== undefined) updateData.course_name = course_name;
      if (deadline !== undefined) updateData.deadline = new Date(deadline).toISOString();
      if (reminder_times !== undefined) updateData.reminder_times = reminder_times;
      if (reminder_days_before !== undefined) updateData.reminder_days_before = reminder_days_before;
      if (reminder_hours_before !== undefined) updateData.reminder_hours_before = reminder_hours_before;
    } else {
      // Private DDL: allow all fields
      if (title !== undefined) updateData.title = title;
      if (description !== undefined) updateData.description = description;
      if (course_name !== undefined) updateData.course_name = course_name;
      if (deadline !== undefined) updateData.deadline = new Date(deadline).toISOString();
      if (priority !== undefined) updateData.priority = priority;
      if (attachment_urls !== undefined) updateData.attachment_urls = attachment_urls;
      if (reminder_days_before !== undefined) updateData.reminder_days_before = reminder_days_before;
      if (reminder_hours_before !== undefined) updateData.reminder_hours_before = reminder_hours_before;
      if (reminder_times !== undefined) updateData.reminder_times = reminder_times;
    }

    const { data, error } = await supabase
      .from('ddls')
      .update(updateData)
      .eq('id', id)
      .select('*, users!ddls_created_by_users_id_fk(name, role, avatar_url), classes(id, name)')
      .single();

    if (error) {
      return NextResponse.json({ error: '更新DDL失败: ' + error.message }, { status: 500 });
    }

    // Notify all class students if public DDL was updated
    if (existingDdl.is_public) {
      // Get all class members
      let allStudentIds: string[] = [];
      const classId = data.class_id || existingDdl.class_id;
      if (classId) {
        const { data: members } = await supabase
          .from('class_members')
          .select('user_id')
          .eq('class_id', classId);
        if (members) {
          allStudentIds = members.map((m: { user_id: string }) => m.user_id);
        }
      }

      const className = (existingDdl.classes as { id: string; name: string } | null)?.name || '未知班级';

      // Send ddl_updated notification to ALL class students
      if (allStudentIds.length > 0) {
        const notifs = allStudentIds.map((uid: string) => ({
          user_id: uid,
          ddl_id: id,
          type: 'ddl_updated',
          message: `DDL更新: "${data.title}" (${className})`,
        }));
        await supabase.from('notifications').insert(notifs);
      }

      // If deadline or reminder settings changed, regenerate alarm notifications for all students
      if (deadline !== undefined || reminder_times !== undefined || reminder_days_before !== undefined || reminder_hours_before !== undefined) {
        const ddlDeadline = new Date(data.deadline);
        const ddlReminderTimes = data.reminder_times && Array.isArray(data.reminder_times) && data.reminder_times.length > 0
          ? data.reminder_times as { months?: number; weeks?: number; days?: number; hours?: number; exact_time?: string }[]
          : [{ days: data.reminder_days_before ?? 1, hours: data.reminder_hours_before ?? 1 }];

        // Remember which users had already read their old alarms (so we don't re-ring)
        const { data: oldAlarms } = await supabase
          .from('notifications')
          .select('user_id, is_read')
          .eq('ddl_id', id)
          .eq('type', 'alarm');
        const readUserSet = new Set(
          (oldAlarms || []).filter((a: { is_read: boolean }) => a.is_read).map((a: { user_id: string }) => a.user_id)
        );

        // Delete old alarm notifications for this DDL
        const { error: delAlarmError } = await supabase
          .from('notifications')
          .delete()
          .eq('ddl_id', id)
          .eq('type', 'alarm');
        if (delAlarmError) {
          console.error('[DDL-UPDATE] Failed to delete old alarms:', delAlarmError);
        }

        // Get subscribed students with their custom reminder settings
        const { data: subscribers } = await supabase
          .from('ddl_subscriptions')
          .select('user_id, reminder_times')
          .eq('ddl_id', id);
        const subMap = new Map((subscribers || []).map((s: { user_id: string; reminder_times: unknown }) => [s.user_id, s.reminder_times]));

        // Create alarm notifications for ALL students
        const alarmNotifs = [];
        for (const uid of allStudentIds) {
          // Subscribed students use their custom settings, others use DDL defaults
          const subTimes = subMap.get(uid);
          const reminderTimes = subTimes && Array.isArray(subTimes) && subTimes.length > 0
            ? subTimes as { months?: number; weeks?: number; days?: number; hours?: number; exact_time?: string }[]
            : ddlReminderTimes;
          for (const rt of reminderTimes) {
            const triggerAt = calcTriggerAt(ddlDeadline, rt);
            if (triggerAt > new Date()) {
              // If user already read the old alarm, don't re-ring
              const alreadyRead = readUserSet.has(uid);
              alarmNotifs.push({
                user_id: uid,
                ddl_id: id,
                type: 'alarm',
                message: alarmMessage(data.title, rt),
                trigger_at: triggerAt.toISOString(),
                is_read: alreadyRead,
              });
            }
          }
        }
        if (alarmNotifs.length > 0) {
          await supabase.from('notifications').insert(alarmNotifs);
        }
      }
    }

    // Update alarm notifications for private DDL if deadline or reminder changed
    if (!existingDdl.is_public && (deadline !== undefined || reminder_days_before !== undefined || reminder_hours_before !== undefined || reminder_times !== undefined)) {
      const newDeadline = new Date(deadline || existingDdl.deadline);
      const finalReminderTimes = reminder_times && Array.isArray(reminder_times) && reminder_times.length > 0
        ? reminder_times
        : [{ days: reminder_days_before ?? data.reminder_days_before ?? 1, hours: reminder_hours_before ?? data.reminder_hours_before ?? 1 }];

      // Remember if user already read old alarm (so we don't re-ring)
      const { data: oldAlarms } = await supabase
        .from('notifications')
        .select('is_read')
        .eq('ddl_id', id)
        .eq('type', 'alarm')
        .eq('user_id', existingDdl.created_by);
      const alreadyRead = oldAlarms && oldAlarms.length > 0 && oldAlarms[0].is_read;

      // Delete old alarm notifications
      await supabase
        .from('notifications')
        .delete()
        .eq('ddl_id', id)
        .eq('type', 'alarm');

      // Create new alarm notifications for each reminder time
      const alarmNotifs = [];
      for (const rt of finalReminderTimes) {
        const triggerAt = calcTriggerAt(newDeadline, rt);
        if (triggerAt > new Date()) {
          alarmNotifs.push({
            user_id: existingDdl.created_by,
            ddl_id: id,
            type: 'alarm',
            message: alarmMessage(data.title, rt),
            trigger_at: triggerAt.toISOString(),
            is_read: alreadyRead,
          });
        }
      }

      if (alarmNotifs.length > 0) {
        await supabase.from('notifications').insert(alarmNotifs);
      }
    }

    return NextResponse.json({ ddl: data });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    return NextResponse.json({ error: '更新DDL失败: ' + message }, { status: 500 });
  }
}

// DELETE /api/ddl/[id] - 删除DDL
// 私有DDL：创建者可删除
// 公有DDL：发布者（老师）可删除，需确认
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    // Parse body for user_id and confirm flag
    let body: Record<string, unknown> = {};
    try {
      body = await request.json();
    } catch {
      // No body
    }
    // Support user_id from both query params and body
    const urlUserId = request.nextUrl.searchParams.get('user_id');
    const userId = (body.user_id as string | undefined) || urlUserId || undefined;
    const confirm = body.confirm as boolean | undefined;

    // Check if DDL exists and get details
    const { data: existingDdl, error: fetchError } = await supabase
      .from('ddls')
      .select('*, classes(id, name)')
      .eq('id', id)
      .single();

    if (fetchError || !existingDdl) {
      return NextResponse.json({ error: 'DDL不存在' }, { status: 404 });
    }

    if (existingDdl.is_public) {
      // 公有DDL：只有创建者(老师)可以删除
      if (!userId) {
        return NextResponse.json({ error: '请先登录后再操作' }, { status: 401 });
      }
      if (userId !== existingDdl.created_by) {
        return NextResponse.json({ error: '只有发布者可以删除公有DDL' }, { status: 403 });
      }
      // Verify the user is a teacher
      const { data: deleter, error: userError } = await supabase
        .from('users')
        .select('role')
        .eq('id', userId)
        .single();
      if (userError || !deleter || deleter.role !== 'teacher') {
        return NextResponse.json({ error: '只有老师可以删除公有DDL' }, { status: 403 });
      }

      // Get all class members (students) before deleting, not just subscribers
      // Since public DDL alarms are sent to ALL students regardless of subscription
      let allStudentIds: string[] = [];
      if (existingDdl.class_id) {
        const { data: members } = await supabase
          .from('class_members')
          .select('user_id')
          .eq('class_id', existingDdl.class_id);
        if (members) {
          allStudentIds = members.map((m: { user_id: string }) => m.user_id);
        }
      }
      // Also include subscribed students who may not be in the class
      const { data: subscribers } = await supabase
        .from('ddl_subscriptions')
        .select('user_id')
        .eq('ddl_id', id);
      const subscriberIds = (subscribers || []).map((s: { user_id: string }) => s.user_id);
      const notifyUserIds = [...new Set([...allStudentIds, ...subscriberIds])].filter((uid: string) => uid !== userId);

      // Prepare ddl_deleted notification info (ddl_id must be null because the DDL will be deleted,
      // and ON DELETE CASCADE would remove notifications with the ddl_id)
      const className = (existingDdl.classes as { id: string; name: string } | null)?.name || '';
      const classInfo = className ? ` (${className})` : '';
      const deletedMessage = `DDL已删除: "${existingDdl.title}"${classInfo}`;

      // Cascade delete: notifications → ddl_ratings → comments → ddl_subscriptions → ddls
      await supabase.from('notifications').delete().eq('ddl_id', id);
      await supabase.from('ddl_ratings').delete().eq('ddl_id', id);
      await supabase.from('comments').delete().eq('ddl_id', id);
      await supabase.from('ddl_subscriptions').delete().eq('ddl_id', id);

      const { error } = await supabase
        .from('ddls')
        .delete()
        .eq('id', id);

      if (error) {
        return NextResponse.json({ error: '删除DDL失败: ' + error.message }, { status: 500 });
      }

      // Send ddl_deleted notification to ALL class students AFTER ddl is deleted
      // (ddl_id is null because ON DELETE CASCADE would remove it otherwise)
      if (notifyUserIds.length > 0) {
        const notifs = notifyUserIds.map((uid: string) => ({
          user_id: uid,
          ddl_id: null,
          type: 'ddl_deleted',
          message: deletedMessage,
        }));
        await supabase.from('notifications').insert(notifs);
      }

      return NextResponse.json({ success: true, deleted_public: true });
    } else {
      // 私有DDL：只有创建者可删除
      if (userId && userId !== existingDdl.created_by) {
        return NextResponse.json({ error: '只有创建者可以删除私有DDL' }, { status: 403 });
      }
      // Cascade delete: notifications → ddl_ratings → comments → ddl_subscriptions → ddls
      await supabase.from('notifications').delete().eq('ddl_id', id);
      await supabase.from('ddl_ratings').delete().eq('ddl_id', id);
      await supabase.from('comments').delete().eq('ddl_id', id);
      await supabase.from('ddl_subscriptions').delete().eq('ddl_id', id);

      const { error } = await supabase
        .from('ddls')
        .delete()
        .eq('id', id);

      if (error) {
        return NextResponse.json({ error: '删除DDL失败: ' + error.message }, { status: 500 });
      }

      return NextResponse.json({ success: true });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    return NextResponse.json({ error: '删除DDL失败: ' + message }, { status: 500 });
  }
}
