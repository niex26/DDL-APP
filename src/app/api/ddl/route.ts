import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/storage/database/supabase-client';

// Helper: calculate trigger_at from reminder_time entry
function calcTriggerAt(deadlineDate: Date, rt: { months?: number; weeks?: number; days?: number; hours?: number; exact_time?: string }): Date {
  // 优先使用 exact_time（日历模式），否则用 deadline - months*30d - weeks*7d - days*24h - hours*1h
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
  if (rt.exact_time) {
    const parts: string[] = [];
    if (months > 0) parts.push(`${months} 个月`);
    if (weeks > 0) parts.push(`${weeks} 周`);
    if (days > 0) parts.push(`${days} 天`);
    if (hours > 0) parts.push(`${hours} 小时`);
    if (parts.length > 0) return `DDL提醒: "${title}" 将在 ${parts.join(' ')}后到期！`;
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

// GET /api/ddl - 获取DDL列表
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const user_id = searchParams.get('user_id');
    const role = searchParams.get('role');
    const type = searchParams.get('type'); // 'public' | 'my' | 'all'
    const sort = searchParams.get('sort') || 'newest'; // 'newest' | 'deadline' | 'priority'
    const search = searchParams.get('search');
    const course_name = searchParams.get('course_name');

    if (!user_id) {
      return NextResponse.json({ error: 'user_id 参数必填' }, { status: 400 });
    }

    let query;

    if (type === 'public') {
      // 公有DDL：只显示学生已加入班级的公有DDL
      if (role === 'student') {
        // Get student's class IDs
        const { data: memberships } = await supabase
          .from('class_members')
          .select('class_id')
          .eq('user_id', user_id);

        const classIds = (memberships || []).map((m: { class_id: string }) => m.class_id);

        if (classIds.length === 0) {
          return NextResponse.json({ ddls: [] });
        }

        query = supabase
          .from('ddls')
          .select('*, users!ddls_created_by_fkey(name, role, avatar_url), classes(id, name)')
          .eq('is_public', true)
          .eq('is_published', true)
          .in('class_id', classIds);
      } else {
        // Teacher sees all public DDLs they created
        query = supabase
          .from('ddls')
          .select('*, users!ddls_created_by_fkey(name, role, avatar_url), classes(id, name)')
          .eq('is_public', true)
          .eq('is_published', true)
          .eq('created_by', user_id);
      }
    } else if (type === 'my') {
      // 我的DDL：私有DDL(自己创建) + 公有DDL(通过订阅关联)
      // First get user's private DDLs
      const { data: privateDdls, error: privateError } = await supabase
        .from('ddls')
        .select('*, users!ddls_created_by_fkey(name, role, avatar_url)')
        .eq('created_by', user_id)
        .eq('is_public', false);

      if (privateError) {
        return NextResponse.json({ error: '获取私有DDL失败: ' + privateError.message }, { status: 500 });
      }

      // Then get subscribed public DDLs only (private DDLs are already included above)
      const { data: subscriptions, error: subError } = await supabase
        .from('ddl_subscriptions')
        .select('ddl_id, is_completed, completed_at, reminder_days_before, reminder_hours_before, reminder_times, ddls(*, users!ddls_created_by_fkey(name, role, avatar_url))')
        .eq('user_id', user_id);

      if (subError) {
        return NextResponse.json({ error: '获取订阅失败: ' + subError.message }, { status: 500 });
      }

      // Only include public DDLs from subscriptions (private DDLs are already in privateDdls)
      const publicDdls = (subscriptions || [])
        .filter((sub: Record<string, unknown>) => {
          const ddl = sub.ddls as Record<string, unknown>;
          return ddl && ddl.is_public === true;
        })
        .map((sub: Record<string, unknown>) => {
          const ddl = sub.ddls as Record<string, unknown>;
          return {
            ...ddl,
            subscription: {
              is_completed: sub.is_completed,
              completed_at: sub.completed_at,
              reminder_days_before: sub.reminder_days_before,
              reminder_hours_before: sub.reminder_hours_before,
              reminder_times: sub.reminder_times,
            }
          };
        });

      // For private DDLs, get completion info from subscriptions
      const privateSubMap: Record<string, { is_completed: boolean; completed_at: string | null; reminder_days_before: number; reminder_hours_before: number; reminder_times?: unknown[] }> = {};
      for (const sub of (subscriptions || [])) {
        const subRec = sub as Record<string, unknown>;
        const ddl = subRec.ddls as Record<string, unknown> | null;
        if (ddl && ddl.is_public === false) {
          privateSubMap[subRec.ddl_id as string] = {
            is_completed: subRec.is_completed as boolean,
            completed_at: (subRec.completed_at as string) || null,
            reminder_days_before: subRec.reminder_days_before as number,
            reminder_hours_before: subRec.reminder_hours_before as number,
            reminder_times: subRec.reminder_times as unknown[] | undefined,
          };
        }
      }

      // For private DDLs, add completion info
      const privateDdlsData = (privateDdls || []).map((ddl: Record<string, unknown>) => ({
        ...ddl,
        is_private: true,
        subscription: privateSubMap[ddl.id as string] || { is_completed: false, completed_at: null, reminder_days_before: 1, reminder_hours_before: 0 },
      }));

      let allDdls = [...privateDdlsData, ...publicDdls];

      // Apply search filter
      if (search) {
        const searchLower = search.toLowerCase();
        allDdls = allDdls.filter((ddl: Record<string, unknown>) =>
          (ddl.title as string || '').toLowerCase().includes(searchLower) ||
          (ddl.course_name as string || '').toLowerCase().includes(searchLower) ||
          (ddl.description as string || '').toLowerCase().includes(searchLower)
        );
      }

      // Apply course filter
      if (course_name) {
        allDdls = allDdls.filter((ddl: Record<string, unknown>) => ddl.course_name === course_name);
      }

      // Sort (within each sort, expired/completed DDLs always go below active ones)
      const now = new Date();
      const getStatusWeight = (ddl: Record<string, unknown>): number => {
        const isCompleted = (ddl.subscription as Record<string, unknown>)?.is_completed as boolean;
        if (isCompleted) return 2; // 已完成 → 最底部
        const deadline = new Date(ddl.deadline as string);
        if (deadline < now) return 1; // 已过期 → 过期区
        return 0; // 进行中 → 顶部
      };

      if (sort === 'deadline') {
        allDdls.sort((a: Record<string, unknown>, b: Record<string, unknown>) => {
          const wa = getStatusWeight(a), wb = getStatusWeight(b);
          if (wa !== wb) return wa - wb;
          return new Date(a.deadline as string).getTime() - new Date(b.deadline as string).getTime();
        });
      } else if (sort === 'priority') {
        const priorityOrder: Record<string, number> = { urgent: 0, high: 1, medium: 2, normal: 2, low: 3 };
        allDdls.sort((a: Record<string, unknown>, b: Record<string, unknown>) => {
          const wa = getStatusWeight(a), wb = getStatusWeight(b);
          if (wa !== wb) return wa - wb;
          return (priorityOrder[a.priority as string] ?? 2) - (priorityOrder[b.priority as string] ?? 2);
        });
      } else {
        allDdls.sort((a: Record<string, unknown>, b: Record<string, unknown>) => {
          const wa = getStatusWeight(a), wb = getStatusWeight(b);
          if (wa !== wb) return wa - wb;
          return new Date(b.created_at as string).getTime() - new Date(a.created_at as string).getTime();
        });
      }

      // Add rating info for each DDL
      const ddlIds = allDdls.map((d: Record<string, unknown>) => d.id);
      let ratingMap: Record<string, { avg: number; count: number; sum: number }> = {};
      if (ddlIds.length > 0) {
        const { data: ratings } = await supabase
          .from('ddl_ratings')
          .select('ddl_id, score')
          .in('ddl_id', ddlIds);
        if (ratings) {
          for (const r of ratings) {
            if (!ratingMap[r.ddl_id]) ratingMap[r.ddl_id] = { avg: 0, count: 0, sum: 0 };
            ratingMap[r.ddl_id].count++;
            ratingMap[r.ddl_id].sum += parseFloat(r.score);
          }
          for (const id of Object.keys(ratingMap)) {
            ratingMap[id].avg = Math.round((ratingMap[id].sum / ratingMap[id].count) * 10) / 10;
          }
        }
      }

      const result = allDdls.map((ddl: Record<string, unknown>) => ({
        ...ddl,
        rating_info: ratingMap[ddl.id as string] || { avg: 0, count: 0 }
      }));

      return NextResponse.json({ ddls: result });
    } else {
      // All DDLs
      query = supabase
        .from('ddls')
        .select('*, users!ddls_created_by_fkey(name, role, avatar_url)')
        .eq('is_published', true);
    }

    // Apply filters for public/all queries
    if (search) {
      query = query.or(`title.ilike.%${search}%,course_name.ilike.%${search}%,description.ilike.%${search}%`);
    }
    if (course_name) {
      query = query.eq('course_name', course_name);
    }

    // Sort — priority uses in-memory sort (DB sorts alphabetically which is wrong)
    const priorityOrder: Record<string, number> = { urgent: 0, high: 1, medium: 2, normal: 2, low: 3 };
    if (sort === 'deadline') {
      query = query.order('deadline', { ascending: true });
    } else if (sort !== 'priority') {
      query = query.order('created_at', { ascending: false });
    }

    const { data, error } = await query;

    if (error) {
      return NextResponse.json({ error: '获取DDL失败: ' + error.message }, { status: 500 });
    }

    // In-memory priority sort (DB sorts alphabetically: high < low < medium, wrong order)
    if (sort === 'priority' && data) {
      (data as Record<string, unknown>[]).sort((a, b) => {
        const pa = priorityOrder[(a.priority as string)] ?? 9;
        const pb = priorityOrder[(b.priority as string)] ?? 9;
        return pa - pb;
      });
    }

    // Add rating info
    const ddlIds = (data || []).map((d: Record<string, unknown>) => d.id);
    let ratingMap: Record<string, { avg: number; count: number; sum: number; distribution: Record<string, number> }> = {};
    if (ddlIds.length > 0) {
      const { data: ratings } = await supabase
        .from('ddl_ratings')
        .select('ddl_id, score')
        .in('ddl_id', ddlIds);
      if (ratings) {
        for (const r of ratings) {
          if (!ratingMap[r.ddl_id]) {
            ratingMap[r.ddl_id] = { avg: 0, count: 0, sum: 0, distribution: { '5': 0, '4': 0, '3': 0, '2': 0, '1': 0 } };
          }
          ratingMap[r.ddl_id].count++;
          ratingMap[r.ddl_id].sum += parseFloat(r.score);
          const bucket = Math.floor(parseFloat(r.score)).toString();
          if (ratingMap[r.ddl_id].distribution[bucket] !== undefined) {
            ratingMap[r.ddl_id].distribution[bucket]++;
          }
        }
        for (const id of Object.keys(ratingMap)) {
          ratingMap[id].avg = Math.round((ratingMap[id].sum / ratingMap[id].count) * 10) / 10;
        }
      }
    }

    // Add subscription info for students viewing public DDLs
    let subMap: Record<string, { is_completed: boolean; completed_at: string | null; reminder_days_before: number; reminder_hours_before: number; reminder_times?: unknown[] }> = {};
    if (type === 'public' && role === 'student' && ddlIds.length > 0) {
      const { data: subs } = await supabase
        .from('ddl_subscriptions')
        .select('ddl_id, is_completed, completed_at, reminder_days_before, reminder_hours_before, reminder_times')
        .eq('user_id', user_id)
        .in('ddl_id', ddlIds);
      if (subs) {
        for (const s of subs) {
          subMap[s.ddl_id] = {
            is_completed: s.is_completed,
            completed_at: s.completed_at,
            reminder_days_before: s.reminder_days_before,
            reminder_hours_before: s.reminder_hours_before,
            reminder_times: s.reminder_times as unknown[] | undefined,
          };
        }
      }
    }

    const now = new Date();
    const result = (data || []).map((ddl: Record<string, unknown>) => ({
      ...ddl,
      subscription: subMap[ddl.id as string] || null,
      rating_info: ratingMap[ddl.id as string] || { avg: 0, count: 0, distribution: { '5': 0, '4': 0, '3': 0, '2': 0, '1': 0 } }
    }));

    // 排序：未完成未过期(0) → 已过期未完成(1) → 已完成(2)
    result.sort((a: Record<string, unknown>, b: Record<string, unknown>) => {
      const aExpired = new Date(a.deadline as string) < now;
      const bExpired = new Date(b.deadline as string) < now;
      const aCompleted = (a.subscription as Record<string, unknown>)?.is_completed === true;
      const bCompleted = (b.subscription as Record<string, unknown>)?.is_completed === true;

      const aGroup = aCompleted ? 2 : (aExpired ? 1 : 0);
      const bGroup = bCompleted ? 2 : (bExpired ? 1 : 0);
      return aGroup - bGroup;
    });

    return NextResponse.json({ ddls: result });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    return NextResponse.json({ error: '获取DDL失败: ' + message }, { status: 500 });
  }
}

// POST /api/ddl - 创建DDL
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { title, description, course_name, deadline, created_by, is_public = true, priority = 'normal', attachment_urls, reminder_days_before, reminder_hours_before, reminder_times, class_ids } = body;

    if (!title || !deadline || !created_by) {
      return NextResponse.json({ error: '标题、截止时间和创建者不能为空' }, { status: 400 });
    }

    // 截止时间必须晚于当前时间
    // 将deadline转为带时区的ISO字符串，防止PostgreSQL把无时区字符串当UTC处理
    const deadlineDate = new Date(deadline);
    const deadlineWithTimezone = deadlineDate.toISOString();
    const minDeadline = new Date(Date.now() + 60 * 1000);
    if (deadlineDate <= minDeadline) {
      return NextResponse.json({ error: '截止时间必须晚于当前时间' }, { status: 400 });
    }

    // Verify creator exists in users table
    const { data: creator } = await supabase
      .from('users')
      .select('id, role')
      .eq('id', created_by)
      .single();
    if (!creator) {
      return NextResponse.json({ error: '用户不存在，请重新登录', code: 'USER_NOT_FOUND' }, { status: 401 });
    }

    // Verify user role for public DDL
    if (is_public) {
      if (creator.role !== 'teacher') {
        return NextResponse.json({ error: '只有老师可以发布公有DDL' }, { status: 403 });
      }

      // Public DDL must have at least one class
      if (!class_ids || !Array.isArray(class_ids) || class_ids.length === 0) {
        return NextResponse.json({ error: '公有DDL必须至少选择一个班级' }, { status: 400 });
      }

      // Verify all classes belong to this teacher
      const { data: classList } = await supabase
        .from('classes')
        .select('id, teacher_id')
        .in('id', class_ids);
      if (!classList || classList.length !== class_ids.length) {
        return NextResponse.json({ error: '部分班级不存在' }, { status: 403 });
      }
      if (classList.some((c: { teacher_id: string }) => c.teacher_id !== created_by)) {
        return NextResponse.json({ error: '只能向自己的班级发布DDL' }, { status: 403 });
      }
    }

    // For public DDL with multiple classes, create one DDL per class
    const targetClassIds = is_public ? class_ids : [null];
    const createdDdls = [];

    // 处理 reminder_times：若未提供，使用默认单条提醒
    if (!reminder_times || !Array.isArray(reminder_times) || reminder_times.length === 0) {
      return NextResponse.json({ error: '请至少设置一条提醒时间' }, { status: 400 });
    }
    const finalReminderTimes = reminder_times;

    // 校验所有提醒时间（含 fallback）必须晚于当前时间
    {
      const now = Date.now();
      for (const rt of finalReminderTimes) {
        const triggerAt = calcTriggerAt(deadlineDate, rt);
        if (triggerAt.getTime() <= now + 60 * 1000) {
          return NextResponse.json({ error: '提醒时间必须晚于当前时间至少1分钟，请调整提醒设置' }, { status: 400 });
        }
      }
      // 校验提醒时间之间至少间隔1分钟
      if (finalReminderTimes.length > 1) {
        const triggerMs = finalReminderTimes.map(rt => calcTriggerAt(deadlineDate, rt).getTime()).sort((a, b) => a - b);
        for (let i = 1; i < triggerMs.length; i++) {
          if (triggerMs[i] - triggerMs[i - 1] < 60 * 1000) {
            return NextResponse.json({ error: '提醒时间之间至少间隔1分钟，请调整提醒设置' }, { status: 400 });
          }
        }
      }
    }

    for (const cid of targetClassIds) {
      const { data, error } = await supabase
        .from('ddls')
        .insert({
          title,
          description,
          course_name,
          deadline: deadlineWithTimezone,
          created_by,
          is_public,
          priority,
          attachment_urls: attachment_urls || null,
          reminder_days_before: reminder_days_before ?? 1,
          reminder_hours_before: reminder_hours_before ?? 1,
          reminder_times: finalReminderTimes,
          class_id: cid,
        })
        .select('*, users!ddls_created_by_fkey(name, role, avatar_url)')
        .single();

      if (error) {
        return NextResponse.json({ error: '创建DDL失败: ' + error.message }, { status: 500 });
      }

      // Auto-subscribe creator for private DDL
      if (!is_public) {
        await supabase
          .from('ddl_subscriptions')
          .insert({
            ddl_id: data.id,
            user_id: created_by,
            reminder_days_before: reminder_days_before ?? 1,
            reminder_hours_before: reminder_hours_before ?? 1,
            reminder_times: finalReminderTimes,
          });
      }

      // For public DDL: send new_ddl notifications AND create alarm for all students
      if (is_public && cid) {
        const { data: members } = await supabase
          .from('class_members')
          .select('user_id')
          .eq('class_id', cid);

        const studentIds = (members || []).map((m: { user_id: string }) => m.user_id);

        if (studentIds.length > 0) {
          // Auto-subscribe all students in the class to this public DDL
          const subs = studentIds.map((uid: string) => ({
            ddl_id: data.id,
            user_id: uid,
            reminder_days_before: reminder_days_before ?? 1,
            reminder_hours_before: reminder_hours_before ?? 1,
            reminder_times: finalReminderTimes,
          }));
          await supabase.from('ddl_subscriptions').upsert(subs, { onConflict: 'ddl_id,user_id' });

          // Send new_ddl notifications
          const notifs = studentIds.map((uid: string) => ({
            user_id: uid,
            ddl_id: data.id,
            type: 'new_ddl',
            message: `新DDL发布: ${data.title}`,
          }));
          await supabase.from('notifications').insert(notifs);

          // Create alarm notifications for each student (using DDL's reminder_times)
          const dlDate = new Date(deadline);
          const alarmNotifs = [];
          for (const uid of studentIds) {
            for (const rt of finalReminderTimes) {
              const triggerAt = calcTriggerAt(dlDate, rt);
              if (triggerAt > new Date()) {
                alarmNotifs.push({
                  user_id: uid,
                  ddl_id: data.id,
                  type: 'alarm',
                  message: alarmMessage(title, rt),
                  trigger_at: triggerAt.toISOString(),
                });
              }
            }
          }
          if (alarmNotifs.length > 0) {
            await supabase.from('notifications').insert(alarmNotifs);
          }
        }
      }

      createdDdls.push(data);
    }

    // Create alarm notifications for private DDL (creator only)
    if (!is_public && createdDdls.length > 0) {
      const dlDate = new Date(deadline);
      const alarmNotifs = [];
      for (const rt of finalReminderTimes) {
        const triggerAt = calcTriggerAt(dlDate, rt);
        if (triggerAt > new Date()) {
          alarmNotifs.push({
            user_id: created_by,
            ddl_id: createdDdls[0].id,
            type: 'alarm',
            message: alarmMessage(title, rt),
            trigger_at: triggerAt.toISOString(),
          });
        }
      }
      if (alarmNotifs.length > 0) {
        await supabase.from('notifications').insert(alarmNotifs);
      }
    }

    // Return first DDL for backward compatibility, or all if multiple
    return NextResponse.json({ ddl: createdDdls[0], ddls: createdDdls });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    return NextResponse.json({ error: '创建DDL失败: ' + message }, { status: 500 });
  }
}
