import { NextResponse } from 'next/server';
import webpush from 'web-push';
import { getSupabaseClient } from '@/storage/database/supabase-client';
import { HttpsProxyAgent } from 'https-proxy-agent';

// VAPID配置
const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || 'BBHe7Ppk2CIYMQDNFESHOZXvCfJscpwZfNZRtCRqifCAD7OuD-P_xxSz41aShgemdXaVGgoiSy9rsqVVZF-HdSg';
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || 'MmSTyEV0RWDh-FvQJ74kf8E4mh_GUB_8JB12VmQsLRE';
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:ddl-app@notification.com';

// HTTP代理配置（用于连接FCM，解决中国服务器FCM被墙问题）
// 设置环境变量 PUSH_PROXY_URL=http://your-proxy:port 即可通过代理发送推送
const PUSH_PROXY_URL = process.env.PUSH_PROXY_URL || '';

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

if (PUSH_PROXY_URL) {
  console.log('[Push/Alarm] 已配置HTTP代理:', PUSH_PROXY_URL);
}

// 获取推送代理agent（如果配置了PUSH_PROXY_URL）
function getPushAgent(): HttpsProxyAgent<string> | undefined {
  if (!PUSH_PROXY_URL) return undefined;
  try {
    return new HttpsProxyAgent(PUSH_PROXY_URL);
  } catch {
    return undefined;
  }
}

// GET /api/push/send-alarm - 检查所有到期闹铃并发送推送通知
// 可由服务器定时调用，也可由外部cron触发
export async function GET() {
  try {
    const supabase = getSupabaseClient();
    const now = new Date().toISOString();

    // 1. 查询所有未读且已到期的alarm通知
    const { data: alarms, error: alarmError } = await supabase
      .from('notifications')
      .select('id, user_id, ddl_id, message, ddls(title, deadline, priority, course_name)')
      .eq('type', 'alarm')
      .eq('is_read', false)
      .lte('trigger_at', now);

    if (alarmError) {
      console.error('[Push/Alarm] 查询闹铃失败:', alarmError);
      return NextResponse.json({ error: '查询闹铃失败' }, { status: 500 });
    }

    if (!alarms || alarms.length === 0) {
      return NextResponse.json({ sent: 0, message: '无到期闹铃' });
    }

    // 2. 过滤掉已完成DDL的闹铃
    const ddlIds = [...new Set(alarms.map((a: { ddl_id: string }) => a.ddl_id).filter(Boolean))];
    const userIds = [...new Set(alarms.map((a: { user_id: string }) => a.user_id))];

    const { data: subs } = await supabase
      .from('ddl_subscriptions')
      .select('ddl_id, user_id, is_completed')
      .in('user_id', userIds)
      .in('ddl_id', ddlIds);

    const completedSet = new Set(
      (subs || [])
        .filter((s: { is_completed: boolean }) => s.is_completed)
        .map((s: { user_id: string; ddl_id: string }) => `${s.user_id}:${s.ddl_id}`)
    );

    const activeAlarms = alarms.filter((a: { user_id: string; ddl_id: string }) =>
      !completedSet.has(`${a.user_id}:${a.ddl_id}`)
    );

    if (activeAlarms.length === 0) {
      return NextResponse.json({ sent: 0, message: '无活跃闹铃' });
    }

    // 3. 获取所有相关用户的推送订阅
    const activeUserIds = [...new Set(activeAlarms.map((a: { user_id: string }) => a.user_id))];
    const { data: pushSubs } = await supabase
      .from('push_subscriptions')
      .select('*')
      .in('user_id', activeUserIds);

    if (!pushSubs || pushSubs.length === 0) {
      return NextResponse.json({ sent: 0, message: '无推送订阅' });
    }

    // 按user_id分组订阅
    const subsByUser: Record<string, typeof pushSubs> = {};
    for (const sub of pushSubs) {
      if (!subsByUser[sub.user_id]) subsByUser[sub.user_id] = [];
      subsByUser[sub.user_id].push(sub);
    }

    // 4. 发送推送通知
    let sentCount = 0;
    let failCount = 0;
    const expiredEndpoints: string[] = [];

    for (const alarm of activeAlarms) {
      const userSubs = subsByUser[alarm.user_id];
      if (!userSubs) continue;

      const ddl = alarm.ddls as unknown as { title: string; deadline: string; priority?: string; course_name?: string } | null;
      const pushPayload = JSON.stringify({
        title: 'DDL提醒',
        body: alarm.message || `「${ddl?.title || '未命名'}」即将到期！`,
        icon: '/favicon.ico',
        tag: `ddl-alarm-${alarm.ddl_id}`,
        ddlId: alarm.ddl_id,
        url: '/',
      });

      for (const sub of userSubs) {
        const pushSubscription = {
          endpoint: sub.endpoint,
          keys: {
            p256dh: sub.p256dh_key,
            auth: sub.auth_key,
          },
        };

        try {
          const agent = getPushAgent();
          const pushOptions: Record<string, unknown> = {};
          if (agent) {
            pushOptions.agent = agent;
          }
          await webpush.sendNotification(pushSubscription, pushPayload, Object.keys(pushOptions).length > 0 ? pushOptions as webpush.RequestOptions : undefined);
          sentCount++;
        } catch (err: unknown) {
          failCount++;
          const statusCode = (err as { statusCode?: number })?.statusCode;
          // 410 = 订阅已过期，需要删除
          if (statusCode === 410 || statusCode === 404) {
            expiredEndpoints.push(sub.endpoint);
          }
          console.error('[Push/Alarm] 发送失败:', statusCode, (err as Error)?.message);
        }
      }
    }

    // 5. 清理过期订阅
    if (expiredEndpoints.length > 0) {
      const { error: delError } = await supabase
        .from('push_subscriptions')
        .delete()
        .in('endpoint', expiredEndpoints);

      if (delError) {
        console.error('[Push/Alarm] 清理过期订阅失败:', delError);
      } else {
        console.log(`[Push/Alarm] 清理了 ${expiredEndpoints.length} 个过期订阅`);
      }
    }

    console.log(`[Push/Alarm] 发送完成: 成功${sentCount}, 失败${failCount}`);
    return NextResponse.json({
      sent: sentCount,
      failed: failCount,
      expiredCleaned: expiredEndpoints.length,
      totalAlarms: activeAlarms.length,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    console.error('[Push/Alarm] 发送闹铃推送失败:', message);
    return NextResponse.json({ error: '发送推送失败: ' + message }, { status: 500 });
  }
}
