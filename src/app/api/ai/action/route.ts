import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/storage/database/supabase-client';

// AI Action 执行路由：接收结构化操作意图，校验权限后执行

interface ActionRequest {
  action: string;
  params: Record<string, unknown>;
  user_id: string;
  user_role: 'teacher' | 'student';
}

// 权限表：定义每个操作允许的角色
const ACTION_PERMISSIONS: Record<string, ('teacher' | 'student')[]> = {
  create_private_ddl: ['student', 'teacher'],
  create_public_ddl: ['teacher'],
  subscribe_ddl: ['student'],
  unsubscribe_ddl: ['student'],
  delete_private_ddl: ['student', 'teacher'],
  delete_public_ddl: ['teacher'],
  complete_ddl: ['student', 'teacher'],
  uncomplete_ddl: ['student', 'teacher'],
  search_ddl: ['student', 'teacher'],
  update_private_ddl: ['student', 'teacher'],
};

function checkPermission(action: string, role: 'teacher' | 'student'): boolean {
  const allowed = ACTION_PERMISSIONS[action];
  if (!allowed) return false;
  return allowed.includes(role);
}

export async function POST(request: NextRequest) {
  try {
    const body: ActionRequest = await request.json();
    const { action, params, user_id, user_role } = body;

    if (!action || !user_id) {
      return NextResponse.json({ error: '缺少操作类型或用户ID' }, { status: 400 });
    }

    // 权限校验
    if (!checkPermission(action, user_role)) {
      const roleLabel = user_role === 'teacher' ? '老师' : '学生';
      return NextResponse.json({
        success: false,
        error: `${roleLabel}没有权限执行此操作`,
        hint: action === 'create_public_ddl' ? '只有老师可以发布公有DDL' :
              action === 'delete_public_ddl' ? '只有老师可以删除公有DDL' :
              '权限不足'
      });
    }

    // 执行操作
    switch (action) {
      case 'create_private_ddl':
        return await handleCreatePrivateDDL(params, user_id);
      case 'create_public_ddl':
        return await handleCreatePublicDDL(params, user_id);
      case 'subscribe_ddl':
        return await handleSubscribeDDL(params, user_id);
      case 'unsubscribe_ddl':
        return await handleUnsubscribeDDL(params, user_id);
      case 'delete_private_ddl':
        return await handleDeletePrivateDDL(params, user_id);
      case 'delete_public_ddl':
        return await handleDeletePublicDDL(params, user_id);
      case 'complete_ddl':
        return await handleCompleteDDL(params, user_id, true);
      case 'uncomplete_ddl':
        return await handleCompleteDDL(params, user_id, false);
      case 'search_ddl':
        return await handleSearchDDL(params, user_id, user_role);
      case 'update_private_ddl':
        return await handleUpdatePrivateDDL(params, user_id);
      default:
        return NextResponse.json({ success: false, error: `未知操作: ${action}` });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    return NextResponse.json({ success: false, error: '操作执行失败: ' + message }, { status: 500 });
  }
}

// ====== 创建私有DDL ======
async function handleCreatePrivateDDL(params: Record<string, unknown>, userId: string) {
  const { title, deadline, course_name, priority, description, reminder_times } = params;
  if (!title || !deadline) {
    return NextResponse.json({ success: false, error: 'DDL标题和截止时间不能为空' });
  }

  // 校验截止时间
  if (new Date(deadline as string) <= new Date()) {
    return NextResponse.json({ success: false, error: '截止时间必须晚于当前时间' });
  }

  const reminderTimes = (reminder_times as unknown[])?.length
    ? reminder_times as unknown[]
    : [{ months: 0, weeks: 0, days: 1, hours: 0 }];

  const { data, error } = await supabase
    .from('ddls')
    .insert({
      title: title as string,
      deadline: deadline as string,
      course_name: (course_name as string) || null,
      priority: (priority as string) || 'normal',
      description: (description as string) || null,
      created_by: userId,
      is_public: false,
      is_published: true,
      reminder_times: reminderTimes,
      reminder_days_before: 1,
      reminder_hours_before: 0,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ success: false, error: '创建失败: ' + error.message });
  }

  // 创建私有DDL的alarm通知
  const dlDate = new Date(deadline as string);
  const alarmNotifs = [];
  for (const rt of reminderTimes) {
    const r = rt as { months?: number; weeks?: number; days?: number; hours?: number };
    const triggerAt = calcTriggerAt(dlDate, r);
    if (triggerAt > new Date()) {
      alarmNotifs.push({
        user_id: userId,
        ddl_id: data.id,
        type: 'alarm',
        message: alarmMessage(title as string, r),
        trigger_at: triggerAt.toISOString(),
      });
    }
  }
  if (alarmNotifs.length > 0) {
    await supabase.from('notifications').insert(alarmNotifs);
  }

  return NextResponse.json({ success: true, data: { id: data.id, title: data.title, deadline: data.deadline } });
}

// ====== 创建公有DDL（老师） ======
async function handleCreatePublicDDL(params: Record<string, unknown>, userId: string) {
  const { title, deadline, course_name, priority, description, class_id, reminder_times } = params;
  if (!title || !deadline) {
    return NextResponse.json({ success: false, error: 'DDL标题和截止时间不能为空' });
  }
  if (!class_id) {
    return NextResponse.json({ success: false, error: '公有DDL需要指定班级，请先确认您有可用的班级' });
  }

  // 校验截止时间
  if (new Date(deadline as string) <= new Date()) {
    return NextResponse.json({ success: false, error: '截止时间必须晚于当前时间' });
  }

  // 验证班级归属
  const { data: classData } = await supabase
    .from('classes')
    .select('id, name')
    .eq('id', class_id as string)
    .eq('teacher_id', userId)
    .single();

  if (!classData) {
    return NextResponse.json({ success: false, error: '班级不存在或不属于您' });
  }

  const reminderTimes = (reminder_times as unknown[])?.length
    ? reminder_times as unknown[]
    : [{ months: 0, weeks: 0, days: 1, hours: 0 }];

  const { data, error } = await supabase
    .from('ddls')
    .insert({
      title: title as string,
      deadline: deadline as string,
      course_name: (course_name as string) || null,
      priority: (priority as string) || 'normal',
      description: (description as string) || null,
      created_by: userId,
      is_public: true,
      is_published: true,
      class_id: class_id as string,
      reminder_times: reminderTimes,
      reminder_days_before: 1,
      reminder_hours_before: 0,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ success: false, error: '创建失败: ' + error.message });
  }

  // 给班级学生发送 new_ddl 通知（不自动订阅）
  const { data: members } = await supabase
    .from('class_members')
    .select('user_id')
    .eq('class_id', class_id as string);

  const studentIds = (members || []).map((m: { user_id: string }) => m.user_id);
  if (studentIds.length > 0) {
    const notifs = studentIds.map((uid: string) => ({
      user_id: uid,
      ddl_id: data.id,
      type: 'new_ddl',
      message: `新DDL发布: ${data.title}`,
    }));
    await supabase.from('notifications').insert(notifs);
  }

  return NextResponse.json({ success: true, data: { id: data.id, title: data.title, deadline: data.deadline, class_name: classData.name } });
}

// ====== 订阅公有DDL ======
async function handleSubscribeDDL(params: Record<string, unknown>, userId: string) {
  const { ddl_id } = params;
  if (!ddl_id) {
    // 尝试按标题查找
    const { title } = params;
    if (title) {
      const { data: ddl } = await supabase
        .from('ddls')
        .select('id, title, deadline, is_public')
        .eq('title', title as string)
        .eq('is_public', true)
        .limit(1);
      if (ddl && ddl.length > 0) {
        return await subscribeToDDL(ddl[0].id, userId);
      }
    }
    return NextResponse.json({ success: false, error: '请指定要订阅的DDL' });
  }
  return await subscribeToDDL(ddl_id as string, userId);
}

async function subscribeToDDL(ddlId: string, userId: string) {
  // 检查DDL是否存在且公有
  const { data: ddl } = await supabase
    .from('ddls')
    .select('id, title, deadline, is_public')
    .eq('id', ddlId)
    .single();

  if (!ddl) {
    return NextResponse.json({ success: false, error: 'DDL不存在' });
  }
  if (!ddl.is_public) {
    return NextResponse.json({ success: false, error: '只能订阅公有DDL' });
  }

  // 检查是否已订阅
  const { data: existing } = await supabase
    .from('ddl_subscriptions')
    .select('id')
    .eq('ddl_id', ddlId)
    .eq('user_id', userId)
    .single();

  if (existing) {
    return NextResponse.json({ success: false, error: '您已订阅此DDL', data: { title: ddl.title } });
  }

  // 获取学生默认提醒设置
  const { data: user } = await supabase
    .from('users')
    .select('default_reminder_days, default_reminder_hours')
    .eq('id', userId)
    .single();

  const reminderDays = user?.default_reminder_days ?? 1;
  const reminderHours = user?.default_reminder_hours ?? 0;
  const reminderTimes = [{ months: 0, weeks: 0, days: reminderDays, hours: reminderHours }];

  // 创建订阅
  const { error } = await supabase
    .from('ddl_subscriptions')
    .insert({
      ddl_id: ddlId,
      user_id: userId,
      reminder_days_before: reminderDays,
      reminder_hours_before: reminderHours,
      reminder_times: reminderTimes,
      is_completed: false,
    });

  if (error) {
    return NextResponse.json({ success: false, error: '订阅失败: ' + error.message });
  }

  // 删除默认alarm通知，替换为自定义alarm
  await supabase
    .from('notifications')
    .delete()
    .eq('user_id', userId)
    .eq('ddl_id', ddlId)
    .eq('type', 'alarm');

  // 创建自定义alarm通知
  const dlDate = new Date(ddl.deadline);
  const alarmNotifs = [];
  for (const rt of reminderTimes) {
    const triggerAt = calcTriggerAt(dlDate, rt);
    if (triggerAt > new Date()) {
      alarmNotifs.push({
        user_id: userId,
        ddl_id: ddlId,
        type: 'alarm',
        message: alarmMessage(ddl.title, rt),
        trigger_at: triggerAt.toISOString(),
      });
    }
  }
  if (alarmNotifs.length > 0) {
    await supabase.from('notifications').insert(alarmNotifs);
  }

  return NextResponse.json({ success: true, data: { title: ddl.title, deadline: ddl.deadline } });
}

// ====== 取消订阅DDL ======
async function handleUnsubscribeDDL(params: Record<string, unknown>, userId: string) {
  const { ddl_id } = params;
  if (!ddl_id) {
    return NextResponse.json({ success: false, error: '请指定要取消订阅的DDL' });
  }

  // 检查是私有DDL则不允许取消订阅（应删除）
  const { data: ddl } = await supabase
    .from('ddls')
    .select('is_public, title')
    .eq('id', ddl_id as string)
    .single();

  if (!ddl) {
    return NextResponse.json({ success: false, error: 'DDL不存在' });
  }
  if (!ddl.is_public) {
    return NextResponse.json({ success: false, error: '私有DDL不能取消订阅，只能删除' });
  }

  const { error } = await supabase
    .from('ddl_subscriptions')
    .delete()
    .eq('ddl_id', ddl_id as string)
    .eq('user_id', userId);

  if (error) {
    return NextResponse.json({ success: false, error: '取消订阅失败: ' + error.message });
  }

  // 删除自定义alarm通知
  await supabase
    .from('notifications')
    .delete()
    .eq('ddl_id', ddl_id as string)
    .eq('user_id', userId)
    .eq('type', 'alarm');

  // 恢复默认alarm通知（基于DDL的reminder_times）
  const { data: ddlFull } = await supabase
    .from('ddls')
    .select('title, deadline, reminder_times')
    .eq('id', ddl_id as string)
    .single();

  if (ddlFull) {
    const ddlReminderTimes = ddlFull.reminder_times && Array.isArray(ddlFull.reminder_times) && ddlFull.reminder_times.length > 0
      ? ddlFull.reminder_times as { months?: number; weeks?: number; days?: number; hours?: number; exact_time?: string }[]
      : [{ days: 1, hours: 0 }];
    const dlDate = new Date(ddlFull.deadline);
    const alarmNotifs = [];
    for (const rt of ddlReminderTimes) {
      const triggerAt = calcTriggerAt(dlDate, rt);
      if (triggerAt > new Date()) {
        alarmNotifs.push({
          user_id: userId,
          ddl_id: ddl_id as string,
          type: 'alarm',
          message: alarmMessage(ddlFull.title, rt),
          trigger_at: triggerAt.toISOString(),
        });
      }
    }
    if (alarmNotifs.length > 0) {
      await supabase.from('notifications').insert(alarmNotifs);
    }
  }

  return NextResponse.json({ success: true, data: { title: ddl.title } });
}

// ====== 删除私有DDL ======
async function handleDeletePrivateDDL(params: Record<string, unknown>, userId: string) {
  const { ddl_id } = params;
  if (!ddl_id) {
    // 尝试按标题查找
    const { title } = params;
    if (title) {
      const { data: ddl } = await supabase
        .from('ddls')
        .select('id')
        .eq('title', title as string)
        .eq('created_by', userId)
        .eq('is_public', false)
        .limit(1);
      if (ddl && ddl.length > 0) {
        return await deletePrivateDDL(ddl[0].id, userId);
      }
    }
    return NextResponse.json({ success: false, error: '请指定要删除的DDL' });
  }
  return await deletePrivateDDL(ddl_id as string, userId);
}

async function deletePrivateDDL(ddlId: string, userId: string) {
  // 验证DDL归属和类型
  const { data: ddl } = await supabase
    .from('ddls')
    .select('id, title, is_public')
    .eq('id', ddlId)
    .eq('created_by', userId)
    .single();

  if (!ddl) {
    return NextResponse.json({ success: false, error: 'DDL不存在或不属于您' });
  }
  if (ddl.is_public) {
    return NextResponse.json({ success: false, error: '公有DDL需要使用删除公有DDL操作' });
  }

  // 删除（CASCADE会删除订阅和通知）
  const { error } = await supabase
    .from('ddls')
    .delete()
    .eq('id', ddlId);

  if (error) {
    return NextResponse.json({ success: false, error: '删除失败: ' + error.message });
  }

  return NextResponse.json({ success: true, data: { title: ddl.title } });
}

// ====== 删除公有DDL（老师） ======
async function handleDeletePublicDDL(params: Record<string, unknown>, userId: string) {
  const { ddl_id } = params;
  if (!ddl_id) {
    return NextResponse.json({ success: false, error: '请指定要删除的DDL ID' });
  }

  // 验证DDL归属
  const { data: ddl } = await supabase
    .from('ddls')
    .select('id, title, is_public, class_id, classes(name)')
    .eq('id', ddl_id as string)
    .eq('created_by', userId)
    .single();

  if (!ddl) {
    return NextResponse.json({ success: false, error: 'DDL不存在或不属于您' });
  }
  if (!ddl.is_public) {
    return NextResponse.json({ success: false, error: '私有DDL请使用删除私有DDL操作' });
  }

  // 获取订阅者列表（通知用）
  const { data: subscribers } = await supabase
    .from('ddl_subscriptions')
    .select('user_id')
    .eq('ddl_id', ddl_id as string);

  const classObj = ddl.classes as unknown;
  const className = (Array.isArray(classObj) && classObj.length > 0) ? (classObj as Array<{ name: string }>)[0].name : (classObj as { name: string } | null)?.name || '';
  const classInfo = className ? ` (${className})` : '';
  const deletedMessage = `DDL已删除: "${ddl.title}"${classInfo}`;
  const subscriberIds = (subscribers || []).map((s: { user_id: string }) => s.user_id);

  // 删除DDL（CASCADE会删除订阅和通知）
  const { error } = await supabase
    .from('ddls')
    .delete()
    .eq('id', ddl_id as string);

  if (error) {
    return NextResponse.json({ success: false, error: '删除失败: ' + error.message });
  }

  // 给学生发送删除通知（ddl_id设null因为DDL已删除）
  if (subscriberIds.length > 0) {
    const notifs = subscriberIds.map((uid: string) => ({
      user_id: uid,
      ddl_id: null,
      type: 'ddl_deleted',
      message: deletedMessage,
    }));
    await supabase.from('notifications').insert(notifs);
  }

  return NextResponse.json({ success: true, data: { title: ddl.title } });
}

// ====== 完成/取消完成DDL ======
async function handleCompleteDDL(params: Record<string, unknown>, userId: string, completed: boolean) {
  const { ddl_id } = params;
  if (!ddl_id) {
    return NextResponse.json({ success: false, error: '请指定DDL' });
  }

  // 查找订阅
  const { data: sub } = await supabase
    .from('ddl_subscriptions')
    .select('id, ddls(title)')
    .eq('ddl_id', ddl_id as string)
    .eq('user_id', userId)
    .single();

  if (!sub) {
    // 对于私有DDL，可能没有订阅记录
    const { data: ddl } = await supabase
      .from('ddls')
      .select('id, title, is_public')
      .eq('id', ddl_id as string)
      .eq('created_by', userId)
      .single();

    if (!ddl) {
      return NextResponse.json({ success: false, error: '未找到此DDL的订阅关系' });
    }

    // 创建订阅记录并标记完成
    await supabase
      .from('ddl_subscriptions')
      .insert({
        ddl_id: ddl_id as string,
        user_id: userId,
        reminder_days_before: 1,
        reminder_hours_before: 0,
        is_completed: completed,
        completed_at: completed ? new Date().toISOString() : null,
      });
  } else {
    await supabase
      .from('ddl_subscriptions')
      .update({
        is_completed: completed,
        completed_at: completed ? new Date().toISOString() : null,
      })
      .eq('id', sub.id);
  }

  const ddlObj = sub?.ddls as unknown;
  const ddlTitle = (Array.isArray(ddlObj) && ddlObj.length > 0) ? (ddlObj as Array<{ title: string }>)[0].title : (ddlObj as { title: string } | null)?.title || '未知';
  return NextResponse.json({ success: true, data: { title: ddlTitle, completed } });
}

// ====== 搜索DDL ======
async function handleSearchDDL(params: Record<string, unknown>, userId: string, userRole: string) {
  const { keyword, type } = params;
  const searchType = (type as string) || 'my';

  if (searchType === 'my' || !searchType) {
    // 搜索我的DDL
    const { data: privateDdls } = await supabase
      .from('ddls')
      .select('id, title, deadline, course_name, priority, is_public, description')
      .eq('created_by', userId)
      .eq('is_public', false);

    const { data: subs } = await supabase
      .from('ddl_subscriptions')
      .select('ddls(id, title, deadline, course_name, priority, is_public, description), is_completed')
      .eq('user_id', userId);

    let allDdls = [
      ...(privateDdls || []),
      ...(subs || []).map((s: Record<string, unknown>) => s.ddls as Record<string, unknown>),
    ].filter(Boolean);

    if (keyword) {
      const kw = (keyword as string).toLowerCase();
      allDdls = allDdls.filter((d: Record<string, unknown>) =>
        (d.title as string || '').toLowerCase().includes(kw) ||
        (d.course_name as string || '').toLowerCase().includes(kw)
      );
    }

    return NextResponse.json({
      success: true,
      data: allDdls.map((d: Record<string, unknown>) => ({
        id: d.id,
        title: d.title,
        deadline: d.deadline,
        course_name: d.course_name,
        priority: d.priority,
        is_public: d.is_public,
      })),
    });
  }

  if (searchType === 'public' && userRole === 'student') {
    // 搜索公有DDL
    const { data: memberships } = await supabase
      .from('class_members')
      .select('class_id')
      .eq('user_id', userId);

    const classIds = (memberships || []).map((m: { class_id: string }) => m.class_id);
    if (classIds.length === 0) {
      return NextResponse.json({ success: true, data: [] });
    }

    let query = supabase
      .from('ddls')
      .select('id, title, deadline, course_name, priority')
      .eq('is_public', true)
      .eq('is_published', true)
      .in('class_id', classIds);

    if (keyword) {
      query = query.or(`title.ilike.%${keyword}%,course_name.ilike.%${keyword}%`);
    }

    const { data } = await query;
    return NextResponse.json({ success: true, data: data || [] });
  }

  // 老师搜索自己的公有DDL
  if (searchType === 'public' && userRole === 'teacher') {
    let query = supabase
      .from('ddls')
      .select('id, title, deadline, course_name, priority')
      .eq('is_public', true)
      .eq('is_published', true)
      .eq('created_by', userId);

    if (keyword) {
      query = query.or(`title.ilike.%${keyword}%,course_name.ilike.%${keyword}%`);
    }

    const { data } = await query;
    return NextResponse.json({ success: true, data: data || [] });
  }

  return NextResponse.json({ success: true, data: [] });
}

// ====== 更新私有DDL ======
async function handleUpdatePrivateDDL(params: Record<string, unknown>, userId: string) {
  const { ddl_id, title, deadline, course_name, priority, description } = params;
  if (!ddl_id) {
    return NextResponse.json({ success: false, error: '请指定要更新的DDL' });
  }

  // 验证DDL归属和类型
  const { data: ddl } = await supabase
    .from('ddls')
    .select('id, title, is_public')
    .eq('id', ddl_id as string)
    .eq('created_by', userId)
    .single();

  if (!ddl) {
    return NextResponse.json({ success: false, error: 'DDL不存在或不属于您' });
  }
  if (ddl.is_public) {
    return NextResponse.json({ success: false, error: '公有DDL不能修改' });
  }

  const updates: Record<string, unknown> = { updated_by: userId };
  if (title) updates.title = title;
  if (deadline) {
    if (new Date(deadline as string) <= new Date()) {
      return NextResponse.json({ success: false, error: '截止时间必须晚于当前时间' });
    }
    updates.deadline = deadline;
  }
  if (course_name !== undefined) updates.course_name = course_name;
  if (priority) updates.priority = priority;
  if (description !== undefined) updates.description = description;

  const { data, error } = await supabase
    .from('ddls')
    .update(updates)
    .eq('id', ddl_id as string)
    .select()
    .single();

  if (error) {
    return NextResponse.json({ success: false, error: '更新失败: ' + error.message });
  }

  return NextResponse.json({ success: true, data: { id: data.id, title: data.title, deadline: data.deadline } });
}

// ====== 工具函数 ======
function calcTriggerAt(deadline: Date, rt: { months?: number; weeks?: number; days?: number; hours?: number }): Date {
  const d = new Date(deadline);
  d.setMonth(d.getMonth() - (rt.months || 0));
  d.setDate(d.getDate() - (rt.weeks || 0) * 7 - (rt.days || 0));
  d.setHours(d.getHours() - (rt.hours || 0));
  return d;
}

function alarmMessage(title: string, rt: { months?: number; weeks?: number; days?: number; hours?: number }): string {
  const { months = 0, weeks = 0, days = 0, hours = 0 } = rt;
  if (months === 0 && weeks === 0 && days === 0 && hours === 0) {
    return `DDL提醒: "${title}" 即将到期！`;
  }
  const parts: string[] = [];
  if (months > 0) parts.push(`${months} 个月`);
  if (weeks > 0) parts.push(`${weeks} 周`);
  if (days > 0) parts.push(`${days} 天`);
  if (hours > 0) parts.push(`${hours} 小时`);
  if (parts.length > 0) return `DDL提醒: "${title}" 将在 ${parts.join(' ')}后到期！`;
  return `DDL提醒: "${title}" 即将到期！`;
}
