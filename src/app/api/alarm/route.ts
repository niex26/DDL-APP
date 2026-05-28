import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/storage/database/supabase-client';

// GET /api/alarm?user_id=xxx - 检查到期闹铃
// GET /api/alarm?sw_check=true - Service Worker后台轮询（查所有用户）
// GET /api/alarm?user_id=xxx&missed_since=ISO_DATE - 检查错过闹铃（浏览器关闭期间漏掉的）
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const user_id = searchParams.get('user_id');
    const sw_check = searchParams.get('sw_check');
    const missed_since = searchParams.get('missed_since');

    // 检查错过闹铃：查询自missed_since以来所有已触发的alarm（含已读的）
    if (user_id && missed_since) {
      const now = new Date().toISOString();
      const { data, error } = await supabase
        .from('notifications')
        .select('*, ddls(title, deadline, priority, course_name)')
        .eq('user_id', user_id)
        .eq('type', 'alarm')
        .gte('trigger_at', missed_since)
        .lte('trigger_at', now);

      if (error) {
        return NextResponse.json({ error: '获取错过闹铃失败: ' + error.message }, { status: 500 });
      }

      const alarms = data || [];
      if (alarms.length === 0) {
        return NextResponse.json({ alarms: [] });
      }

      // 过滤掉已完成的DDL
      const ddlIds = [...new Set(alarms.map((a: { ddl_id: string }) => a.ddl_id).filter(Boolean))];
      const { data: subs } = await supabase
        .from('ddl_subscriptions')
        .select('ddl_id, is_completed')
        .eq('user_id', user_id)
        .in('ddl_id', ddlIds);

      const completedDdlIds = new Set(
        (subs || []).filter((s: { is_completed: boolean; ddl_id: string }) => s.is_completed).map((s: { ddl_id: string }) => s.ddl_id)
      );

      const activeAlarms = alarms.filter((a: { ddl_id: string }) => !completedDdlIds.has(a.ddl_id));
      return NextResponse.json({ alarms: activeAlarms });
    }

    // Service Worker后台轮询：查所有未读alarm并按用户分组
    if (sw_check === 'true') {
      const now = new Date().toISOString();
      const { data, error } = await supabase
        .from('notifications')
        .select('id, user_id, ddl_id, message, trigger_at, ddls(title)')
        .eq('type', 'alarm')
        .eq('is_read', false)
        .lte('trigger_at', now)
        .limit(50);

      if (error || !data || data.length === 0) {
        return NextResponse.json({ alarms: [] });
      }

      // 过滤掉已完成的DDL
      const ddlIds = [...new Set(data.map((a: { ddl_id: string }) => a.ddl_id).filter(Boolean))];
      const { data: subs } = await supabase
        .from('ddl_subscriptions')
        .select('ddl_id, is_completed')
        .in('ddl_id', ddlIds);

      const completedDdlIds = new Set(
        (subs || []).filter((s: { is_completed: boolean }) => s.is_completed).map((s: { ddl_id: string }) => s.ddl_id)
      );

      const activeAlarms = data.filter((a: { ddl_id: string }) => !completedDdlIds.has(a.ddl_id));
      return NextResponse.json({ alarms: activeAlarms });
    }

    // 前端正常查询
    if (!user_id) {
      return NextResponse.json({ error: 'user_id 参数必填' }, { status: 400 });
    }

    const now = new Date().toISOString();

    // 查询所有未读的、已到期的alarm通知
    // 注意：不join ddl_subscriptions，因为公有DDL的alarm可能在学生订阅前就创建
    const { data, error } = await supabase
      .from('notifications')
      .select('*, ddls(title, deadline, priority, course_name)')
      .eq('user_id', user_id)
      .eq('type', 'alarm')
      .eq('is_read', false)
      .lte('trigger_at', now);

    if (error) {
      return NextResponse.json({ error: '获取闹铃失败: ' + error.message }, { status: 500 });
    }

    // 过滤掉已完成的DDL的闹铃（查询用户的订阅完成状态）
    const alarms = data || [];
    if (alarms.length === 0) {
      return NextResponse.json({ alarms: [] });
    }

    // 批量查询相关订阅的完成状态
    const ddlIds = [...new Set(alarms.map((a: { ddl_id: string }) => a.ddl_id).filter(Boolean))];
    const { data: subs } = await supabase
      .from('ddl_subscriptions')
      .select('ddl_id, is_completed')
      .eq('user_id', user_id)
      .in('ddl_id', ddlIds);

    const completedDdlIds = new Set(
      (subs || []).filter((s: { is_completed: boolean; ddl_id: string }) => s.is_completed).map((s: { ddl_id: string }) => s.ddl_id)
    );

    const activeAlarms = alarms.filter((a: { ddl_id: string }) => !completedDdlIds.has(a.ddl_id));

    return NextResponse.json({ alarms: activeAlarms });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    return NextResponse.json({ error: '获取闹铃失败: ' + message }, { status: 500 });
  }
}
