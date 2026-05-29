import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/storage/database/supabase-client';

// GET /api/classes - 获取我的班级列表
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const user_id = searchParams.get('user_id');
    const role = searchParams.get('role');
    const search = searchParams.get('search'); // 搜索老师的 teacher_code

    // 搜索老师（通过teacher_code）
    if (search) {
      const { data: teacher, error } = await supabase
        .from('users')
        .select('id, name, teacher_code, avatar_url')
        .eq('role', 'teacher')
        .eq('teacher_code', search)
        .single();

      if (error || !teacher) {
        return NextResponse.json({ error: '未找到该老师，请检查编号是否正确' }, { status: 404 });
      }

      // 获取该老师的所有班级（不返回邀请码，加入时需单独输入）
      const { data: teacherClasses, error: classError } = await supabase
        .from('classes')
        .select('id, name, created_at')
        .eq('teacher_id', teacher.id);

      if (classError) {
        return NextResponse.json({ error: '获取班级信息失败' }, { status: 500 });
      }

      // 不返回teacher.id给前端，避免用户ID泄露
      const { id: _teacherId, ...safeTeacher } = teacher;
      return NextResponse.json({ teacher: safeTeacher, classes: teacherClasses || [] });
    }

    if (!user_id) {
      return NextResponse.json({ error: '缺少 user_id' }, { status: 400 });
    }

    if (role === 'teacher') {
      // 老师获取自己创建的班级
      const { data: myClasses, error } = await supabase
        .from('classes')
        .select('id, name, invite_code, created_at')
        .eq('teacher_id', user_id);

      if (error) {
        return NextResponse.json({ error: '获取班级列表失败' }, { status: 500 });
      }

      // 为每个班级获取成员数
      const classesWithCount = await Promise.all((myClasses || []).map(async (cls: { id: string; name: string; invite_code: string; created_at: string }) => {
        const { count } = await supabase
          .from('class_members')
          .select('*', { count: 'exact', head: true })
          .eq('class_id', cls.id);
        return { ...cls, member_count: count || 0 };
      }));

      return NextResponse.json({ classes: classesWithCount });
    } else {
      // 学生获取已加入的班级
      const { data: myClasses, error } = await supabase
        .from('class_members')
        .select('class_id, joined_at, classes(id, name, invite_code, created_at, teacher_id, users(name, teacher_code, avatar_url))')
        .eq('user_id', user_id);

      if (error) {
        return NextResponse.json({ error: '获取班级列表失败' }, { status: 500 });
      }

      const formatted = (myClasses || []).map((m: Record<string, unknown>) => ({
        joined_at: m.joined_at,
        ...(m.classes as Record<string, unknown>),
      }));

      return NextResponse.json({ classes: formatted });
    }
  } catch {
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}

// POST /api/classes - 创建班级(老师) 或 加入班级(学生)
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { action, user_id, role } = body;

    if (!user_id) {
      return NextResponse.json({ error: '缺少 user_id' }, { status: 400 });
    }

    if (action === 'create') {
      // 老师创建班级
      if (role !== 'teacher') {
        return NextResponse.json({ error: '只有老师可以创建班级' }, { status: 403 });
      }

      const { name } = body;
      if (!name) {
        return NextResponse.json({ error: '班级名称不能为空' }, { status: 400 });
      }

      // 生成6位邀请码
      const invite_code = Math.random().toString(36).substring(2, 8).toUpperCase();

      const { data, error } = await supabase
        .from('classes')
        .insert({ name, teacher_id: user_id, invite_code })
        .select()
        .single();

      if (error) {
        return NextResponse.json({ error: '创建班级失败: ' + error.message }, { status: 500 });
      }

      return NextResponse.json({ class: data });
    }

    if (action === 'join') {
      // 学生加入班级（需验证邀请码）
      const { class_id, invite_code } = body;
      if (!class_id) {
        return NextResponse.json({ error: '缺少 class_id' }, { status: 400 });
      }
      if (!invite_code) {
        return NextResponse.json({ error: '请输入邀请码' }, { status: 400 });
      }

      // 检查班级是否存在，并验证邀请码
      const { data: classInfo, error: classError } = await supabase
        .from('classes')
        .select('id, name, teacher_id, invite_code, users(name)')
        .eq('id', class_id)
        .single();

      if (classError || !classInfo) {
        return NextResponse.json({ error: '班级不存在' }, { status: 404 });
      }

      if ((classInfo as Record<string, unknown>).invite_code !== invite_code.toUpperCase()) {
        return NextResponse.json({ error: '邀请码错误' }, { status: 403 });
      }

      // 检查是否已加入
      const { data: existing } = await supabase
        .from('class_members')
        .select('id')
        .eq('class_id', class_id)
        .eq('user_id', user_id)
        .single();

      if (existing) {
        return NextResponse.json({ error: '你已经加入了该班级' }, { status: 400 });
      }

      // 加入班级
      const { data, error } = await supabase
        .from('class_members')
        .insert({ class_id, user_id })
        .select()
        .single();

      if (error) {
        return NextResponse.json({ error: '加入班级失败' }, { status: 500 });
      }

      // 加入班级后，自动订阅该班级已有的公有DDL
      const { data: existingDdls } = await supabase
        .from('ddls')
        .select('id, reminder_days_before, reminder_hours_before, reminder_times')
        .eq('class_id', class_id)
        .eq('is_public', true)
        .eq('is_published', true);

      if (existingDdls && existingDdls.length > 0) {
        const subs = existingDdls.map((ddl: { id: string; reminder_days_before: number; reminder_hours_before: number; reminder_times: unknown[] }) => ({
          ddl_id: ddl.id,
          user_id,
          reminder_days_before: ddl.reminder_days_before ?? 1,
          reminder_hours_before: ddl.reminder_hours_before ?? 1,
          reminder_times: ddl.reminder_times ?? [],
        }));
        await supabase.from('ddl_subscriptions').upsert(subs, { onConflict: 'ddl_id,user_id' });

        // 也发送 new_ddl 通知
        const notifs = existingDdls.map((ddl: { id: string }) => ({
          user_id,
          ddl_id: ddl.id,
          type: 'new_ddl',
          message: `你加入的班级有 ${existingDdls.length} 条公有DDL`,
        }));
        await supabase.from('notifications').insert(notifs);
      }

      return NextResponse.json({ membership: data, class: classInfo });
    }

    return NextResponse.json({ error: '未知操作' }, { status: 400 });
  } catch {
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}
