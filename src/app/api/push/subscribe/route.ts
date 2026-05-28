import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseClient } from '@/storage/database/supabase-client';

// POST /api/push/subscribe - 保存用户的推送订阅
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { user_id, subscription } = body;

    if (!user_id || !subscription || !subscription.endpoint) {
      return NextResponse.json({ error: 'user_id 和 subscription 参数必填' }, { status: 400 });
    }

    const supabase = getSupabaseClient();

    const { endpoint } = subscription;
    const p256dh = subscription.keys?.p256dh || '';
    const auth = subscription.keys?.auth || '';
    const user_agent = request.headers.get('user-agent') || '';

    // Upsert: 同一个endpoint只保留一条记录
    const { data, error } = await supabase
      .from('push_subscriptions')
      .upsert(
        {
          user_id,
          endpoint,
          p256dh_key: p256dh,
          auth_key: auth,
          user_agent,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'endpoint' }
      )
      .select()
      .single();

    if (error) {
      console.error('[Push] 保存订阅失败:', error);
      return NextResponse.json({ error: '保存订阅失败: ' + error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, subscription: data });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    return NextResponse.json({ error: '保存订阅失败: ' + message }, { status: 500 });
  }
}

// DELETE /api/push/subscribe - 删除用户的推送订阅
export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json();
    const { user_id, endpoint } = body;

    if (!user_id) {
      return NextResponse.json({ error: 'user_id 参数必填' }, { status: 400 });
    }

    const supabase = getSupabaseClient();

    let query = supabase.from('push_subscriptions').delete().eq('user_id', user_id);
    if (endpoint) {
      query = query.eq('endpoint', endpoint);
    }

    const { error } = await query;

    if (error) {
      return NextResponse.json({ error: '删除订阅失败: ' + error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    return NextResponse.json({ error: '删除订阅失败: ' + message }, { status: 500 });
  }
}

// GET /api/push/subscribe?vapidPublicKey - 获取VAPID公钥
export async function GET() {
  const vapidPublicKey = process.env.VAPID_PUBLIC_KEY || 'BBHe7Ppk2CIYMQDNFESHOZXvCfJscpwZfNZRtCRqifCAD7OuD-P_xxSz41aShgemdXaVGgoiSy9rsqVVZF-HdSg';
  return NextResponse.json({ vapidPublicKey });
}
