import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/storage/database/supabase-client';

function isUpcomingAlarm(n: { type: string; trigger_at: string | null }): boolean {
  if (n.type !== 'alarm' || !n.trigger_at) return false;
  return new Date(n.trigger_at).getTime() > Date.now();
}

// GET /api/notifications?user_id=xxx - 获取通知
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const user_id = searchParams.get('user_id');

    if (!user_id) {
      return NextResponse.json({ error: 'user_id 参数必填' }, { status: 400 });
    }

    // 先获取所有通知，关联DDL基本信息（left join because ddl_deleted notifications have null ddl_id）
    const { data, error } = await supabase
      .from('notifications')
      .select('*, ddls!left(title, deadline, course_name, is_public)')
      .eq('user_id', user_id)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      return NextResponse.json({ error: '获取通知失败: ' + error.message }, { status: 500 });
    }


    // 对alarm类型通知，额外查询ddl_subscriptions来判断是否已完成
    const alarmDdlIds = (data || [])
      .filter((n: { type: string; ddl_id: string }) => n.type === 'alarm' && n.ddl_id)
      .map((n: { ddl_id: string }) => n.ddl_id);

    let completedDdlIds = new Set<string>();
    if (alarmDdlIds.length > 0) {
      const uniqueDdlIds = [...new Set(alarmDdlIds)];
      const { data: subs } = await supabase
        .from('ddl_subscriptions')
        .select('ddl_id, is_completed')
        .in('ddl_id', uniqueDdlIds);
      if (subs) {
        // 如果一个DDL有任何已完成的订阅，就认为它已完成
        for (const s of subs) {
          if (s.is_completed) completedDdlIds.add(s.ddl_id);
        }
      }
    }

    // 过滤掉已完成DDL的alarm通知
    const filteredData = (data || []).filter((n: { type: string; ddl_id: string }) => {
      if (n.type === 'alarm' && completedDdlIds.has(n.ddl_id)) {
        return false;
      }
      return true;
    });

    // Separate alarm notifications by trigger time
    const activeNotifications = filteredData.filter(n => {
      if (n.type !== 'alarm' || !n.trigger_at) return true;
      return !isUpcomingAlarm(n);
    });
    const upcomingAlarms = filteredData.filter(n => isUpcomingAlarm(n) && !n.is_read);

    return NextResponse.json({
      notifications: activeNotifications,
      upcoming_alarms: upcomingAlarms,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    return NextResponse.json({ error: '获取通知失败: ' + message }, { status: 500 });
  }
}

// PUT /api/notifications - 标记已读
export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();
    const { id, mark_all, user_id, exclude_upcoming_alarms } = body;

    if (mark_all && user_id) {
      let query = supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('user_id', user_id)
        .eq('is_read', false);

      // 如果 exclude_upcoming_alarms 为 true，只标记已到期的通知，
      // 未到期的 alarm（trigger_at > now）保留为未读
      if (exclude_upcoming_alarms) {
        const now = new Date().toISOString();
        // 使用 or 条件：标记非alarm类型 OR 已到期的alarm
        query = query.or(`type.neq.alarm,trigger_at.lte.${now}`);
      }

      const { error } = await query;

      if (error) {
        return NextResponse.json({ error: '标记失败: ' + error.message }, { status: 500 });
      }
    } else if (id) {
      const { error } = await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('id', id);

      if (error) {
        return NextResponse.json({ error: '标记失败: ' + error.message }, { status: 500 });
      }
    } else {
      return NextResponse.json({ error: '需要 id 或 mark_all+user_id' }, { status: 400 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    return NextResponse.json({ error: '标记失败: ' + message }, { status: 500 });
  }
}
