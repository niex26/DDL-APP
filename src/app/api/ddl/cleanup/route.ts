import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/storage/database/supabase-client';

// POST /api/ddl/cleanup - 自动清理过期/已完成超过3天的DDL
// 规则：
// 1. 私有DDL：过期3天 或 完成超过3天 → 自动删除
// 2. 公有DDL（老师发布）：不自动删除，一直保留到截止日期后也保留
// 3. 已完成DDL的alarm通知不触发（在alarm API中过滤）
export async function POST(request: NextRequest) {
  try {
    // 简单认证：只允许服务端内部调用（通过header验证）
    const authHeader = request.headers.get('x-cleanup-token');
    const expectedToken = process.env.CLEANUP_TOKEN || 'ddl-cleanup-internal-2025';
    if (authHeader !== expectedToken) {
      return NextResponse.json({ error: '未授权' }, { status: 401 });
    }

    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
    const now = new Date().toISOString();
    let totalDeleted = 0;

    // 找出需要删除的私有DDL：
    // 1. 过期超过3天的私有DDL
    // 2. 完成超过3天的私有DDL
    const { data: privateDdls, error: findError } = await supabase
      .from('ddls')
      .select('id, deadline, is_public, ddl_subscriptions(is_completed, completed_at)')
      .eq('is_public', false);

    if (findError) {
      return NextResponse.json({ error: '查询失败: ' + findError.message }, { status: 500 });
    }

    const toDelete: string[] = [];

    for (const ddl of (privateDdls || [])) {
      // 私有DDL过期超过3天
      if (new Date(ddl.deadline).getTime() < new Date(threeDaysAgo).getTime()) {
        toDelete.push(ddl.id);
        continue;
      }

      // 私有DDL完成超过3天
      const subs = ddl.ddl_subscriptions as unknown as { is_completed: boolean; completed_at: string | null }[];
      if (subs && subs.length > 0) {
        const completedSub = subs.find((s: { is_completed: boolean; completed_at: string | null }) => s.is_completed && s.completed_at);
        if (completedSub && completedSub.completed_at && new Date(completedSub.completed_at).getTime() < new Date(threeDaysAgo).getTime()) {
          toDelete.push(ddl.id);
        }
      }
    }

    // 级联删除每个DDL及其关联数据
    for (const ddlId of toDelete) {
      // 1. 删除通知
      await supabase.from('notifications').delete().eq('ddl_id', ddlId);
      // 2. 删除评分
      await supabase.from('ddl_ratings').delete().eq('ddl_id', ddlId);
      // 3. 删除评论
      await supabase.from('comments').delete().eq('ddl_id', ddlId);
      // 4. 删除订阅
      await supabase.from('ddl_subscriptions').delete().eq('ddl_id', ddlId);
      // 5. 删除DDL本身
      const { error: delError } = await supabase.from('ddls').delete().eq('id', ddlId);
      if (!delError) totalDeleted++;
    }

    return NextResponse.json({
      success: true,
      deleted: totalDeleted,
      message: totalDeleted > 0 ? `已清理${totalDeleted}条过期/已完成DDL` : '无需清理',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    return NextResponse.json({ error: '清理失败: ' + message }, { status: 500 });
  }
}
