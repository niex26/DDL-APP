import { NextResponse } from 'next/server';

// 安全密钥校验，防止误调用清空生产数据
// 只在明确需要清库时，手动带上正确的 INIT_SECRET 调用
export async function POST(request: Request) {
  try {
    // 校验密钥：从环境变量读取，或使用硬编码的安全密钥
    const initSecret = process.env.INIT_SECRET || 'ddl-clean-2026-secure';
    const authHeader = request.headers.get('x-init-secret');

    if (authHeader !== initSecret) {
      console.warn('[INIT] Unauthorized cleanup attempt');
      return NextResponse.json(
        { success: false, error: 'Unauthorized: missing or invalid x-init-secret header' },
        { status: 403 }
      );
    }

    const { getSupabaseClient } = await import('@/storage/database/supabase-client');
    const supabase = getSupabaseClient();

    const tables = [
      'push_subscriptions',
      'notifications',
      'ddl_ratings',
      'comments',
      'ddl_subscriptions',
      'class_members',
      'ddls',
      'classes',
      'verification_codes',
      'users',
    ];

    const results: Record<string, string> = {};

    for (const table of tables) {
      const { error } = await supabase
        .from(table)
        .delete()
        .not('id', 'is', null);

      if (error) {
        const { error: error2 } = await supabase
          .from(table)
          .delete()
          .gte('created_at', '1970-01-01');

        results[table] = error2 ? `error: ${error2.message}` : 'cleaned';
      } else {
        results[table] = 'cleaned';
      }
    }

    console.log('[INIT] Database cleanup results:', JSON.stringify(results));
    return NextResponse.json({ success: true, results });
  } catch (err) {
    console.error('[INIT] Database cleanup failed:', err);
    return NextResponse.json({ success: false, error: String(err) }, { status: 500 });
  }
}
