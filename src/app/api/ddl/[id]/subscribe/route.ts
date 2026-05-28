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

// Helper: create alarm notifications for a user+ddl
async function createAlarmsForUser(userId: string, ddlId: string, reminderTimes: { months?: number; weeks?: number; days?: number; hours?: number; exact_time?: string }[], ddlTitle: string, ddlDeadline: string) {
  const deadlineDate = new Date(ddlDeadline);
  const alarmNotifs = [];
  for (const rt of reminderTimes) {
    const triggerAt = calcTriggerAt(deadlineDate, rt);
    if (triggerAt > new Date()) {
      alarmNotifs.push({
        user_id: userId,
        ddl_id: ddlId,
        type: 'alarm',
        message: alarmMessage(ddlTitle, rt),
        trigger_at: triggerAt.toISOString(),
      });
    }
  }
  if (alarmNotifs.length > 0) {
    await supabase.from('notifications').insert(alarmNotifs);
  }
}

// POST /api/ddl/[id]/subscribe - 订阅DDL（自定义提醒时间）
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const { user_id, reminder_days_before, reminder_hours_before, reminder_times } = body;

    if (!user_id) {
      return NextResponse.json({ error: 'user_id 必填' }, { status: 400 });
    }

    // Get DDL info
    const { data: ddl } = await supabase
      .from('ddls')
      .select('title, deadline, reminder_times, is_public')
      .eq('id', id)
      .single();

    if (!ddl) {
      return NextResponse.json({ error: 'DDL不存在' }, { status: 404 });
    }

    // Process reminder_times: use student's custom settings
    const finalReminderTimes = reminder_times && Array.isArray(reminder_times) && reminder_times.length > 0
      ? reminder_times
      : [{ days: reminder_days_before ?? 1, hours: reminder_hours_before ?? 1 }];

    // 校验提醒时间之间至少间隔1分钟
    if (finalReminderTimes.length > 1) {
      const deadlineDate = new Date(ddl.deadline);
      const triggerMs = finalReminderTimes.map((rt: { months?: number; weeks?: number; days?: number; hours?: number; exact_time?: string }) => calcTriggerAt(deadlineDate, rt).getTime()).sort((a: number, b: number) => a - b);
      for (let i = 1; i < triggerMs.length; i++) {
        if (triggerMs[i] - triggerMs[i - 1] < 60 * 1000) {
          return NextResponse.json({ error: '提醒时间之间至少间隔1分钟，请调整提醒设置' }, { status: 400 });
        }
      }
    }

    // Create or update subscription
    const { data, error } = await supabase
      .from('ddl_subscriptions')
      .upsert({
        ddl_id: id,
        user_id,
        reminder_days_before: reminder_days_before ?? 1,
        reminder_hours_before: reminder_hours_before ?? 1,
        reminder_times: finalReminderTimes,
      }, { onConflict: 'ddl_id,user_id' })
      .select()
      .single();

    if (error) {
      return NextResponse.json({ error: '订阅失败: ' + error.message }, { status: 500 });
    }

    // Delete default alarm notifications for this user+ddl, replace with custom ones
    await supabase
      .from('notifications')
      .delete()
      .eq('user_id', user_id)
      .eq('ddl_id', id)
      .eq('type', 'alarm');

    await createAlarmsForUser(user_id, id, finalReminderTimes as { months?: number; weeks?: number; days?: number; hours?: number; exact_time?: string }[], ddl.title, ddl.deadline);

    return NextResponse.json({ subscription: data });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    return NextResponse.json({ error: '订阅失败: ' + message }, { status: 500 });
  }
}

// PUT /api/ddl/[id]/subscribe - 更新订阅（完成状态、提醒设置）
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const { user_id, is_completed, reminder_days_before, reminder_hours_before, reminder_times } = body;

    if (!user_id) {
      return NextResponse.json({ error: 'user_id 必填' }, { status: 400 });
    }

    const updateData: Record<string, unknown> = {};
    if (is_completed !== undefined) {
      updateData.is_completed = is_completed;
      updateData.completed_at = is_completed ? new Date().toISOString() : null;
    }
    if (reminder_days_before !== undefined) updateData.reminder_days_before = reminder_days_before;
    if (reminder_hours_before !== undefined) updateData.reminder_hours_before = reminder_hours_before;
    if (reminder_times !== undefined) {
      updateData.reminder_times = reminder_times;
      // 校验提醒时间之间至少间隔1分钟
      if (reminder_times.length > 1) {
        const { data: ddl } = await supabase.from('ddls').select('deadline').eq('id', id).single();
        if (ddl) {
          const deadlineDate = new Date(ddl.deadline);
          const triggerMs = reminder_times.map((rt: { months?: number; weeks?: number; days?: number; hours?: number }) => calcTriggerAt(deadlineDate, rt).getTime()).sort((a: number, b: number) => a - b);
          for (let i = 1; i < triggerMs.length; i++) {
            if (triggerMs[i] - triggerMs[i - 1] < 60 * 1000) {
              return NextResponse.json({ error: '提醒时间之间至少间隔1分钟，请调整提醒设置' }, { status: 400 });
            }
          }
        }
      }
    }

    const { data, error } = await supabase
      .from('ddl_subscriptions')
      .update(updateData)
      .eq('ddl_id', id)
      .eq('user_id', user_id)
      .select()
      .single();

    if (error) {
      return NextResponse.json({ error: '更新订阅失败: ' + error.message }, { status: 500 });
    }

    // If reminder_times changed, regenerate alarms
    if (reminder_times && Array.isArray(reminder_times) && reminder_times.length > 0) {
      const { data: ddl } = await supabase
        .from('ddls')
        .select('title, deadline')
        .eq('id', id)
        .single();

      if (ddl) {
        // Delete old alarms for this user+ddl
        await supabase
          .from('notifications')
          .delete()
          .eq('user_id', user_id)
          .eq('ddl_id', id)
          .eq('type', 'alarm');

        await createAlarmsForUser(user_id, id, reminder_times as { months?: number; weeks?: number; days?: number; hours?: number; exact_time?: string }[], ddl.title, ddl.deadline);
      }
    }

    return NextResponse.json({ subscription: data });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    return NextResponse.json({ error: '更新订阅失败: ' + message }, { status: 500 });
  }
}

// DELETE /api/ddl/[id]/subscribe - 取消订阅（取消自定义提醒，恢复默认提醒）
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { searchParams } = new URL(request.url);
    const user_id = searchParams.get('user_id');

    if (!user_id) {
      return NextResponse.json({ error: 'user_id 必填' }, { status: 400 });
    }

    // Get DDL info
    const { data: ddl } = await supabase
      .from('ddls')
      .select('is_public, title, deadline, reminder_times')
      .eq('id', id)
      .single();

    if (!ddl) {
      return NextResponse.json({ error: 'DDL不存在' }, { status: 404 });
    }

    // Delete the subscription
    const { error } = await supabase
      .from('ddl_subscriptions')
      .delete()
      .eq('ddl_id', id)
      .eq('user_id', user_id);

    if (error) {
      return NextResponse.json({ error: '取消订阅失败: ' + error.message }, { status: 500 });
    }

    // Delete custom alarm notifications for this user+ddl
    await supabase
      .from('notifications')
      .delete()
      .eq('user_id', user_id)
      .eq('ddl_id', id)
      .eq('type', 'alarm');

    // If public DDL, restore default alarm notifications (based on DDL's reminder_times)
    if (ddl.is_public) {
      const ddlReminderTimes = ddl.reminder_times && Array.isArray(ddl.reminder_times) && ddl.reminder_times.length > 0
        ? ddl.reminder_times as { months?: number; weeks?: number; days?: number; hours?: number; exact_time?: string }[]
        : [{ days: 1, hours: 0 }];

      await createAlarmsForUser(user_id, id, ddlReminderTimes, ddl.title, ddl.deadline);
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    return NextResponse.json({ error: '取消订阅失败: ' + message }, { status: 500 });
  }
}
