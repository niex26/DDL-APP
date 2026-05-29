import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/storage/database/supabase-client';

// DELETE /api/classes/[id] - 退出班级(学生) 或 删除班级(老师)
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: classId } = await params;
    const { searchParams } = new URL(request.url);
    const user_id = searchParams.get('user_id');
    const role = searchParams.get('role');

    if (!user_id) {
      return NextResponse.json({ error: '缺少 user_id' }, { status: 400 });
    }

    if (role === 'teacher') {
      // 老师删除班级 - 需验证是班级创建者
      const { data: deleted, error } = await supabase
        .from('classes')
        .delete()
        .eq('id', classId)
        .eq('teacher_id', user_id)
        .select('id')
        .single();

      if (error || !deleted) {
        return NextResponse.json({ error: '只能删除自己创建的班级' }, { status: 403 });
      }

      return NextResponse.json({ success: true });
    } else {
      // 学生退出班级
      const { error } = await supabase
        .from('class_members')
        .delete()
        .eq('class_id', classId)
        .eq('user_id', user_id);

      if (error) {
        return NextResponse.json({ error: '退出班级失败' }, { status: 500 });
      }

      return NextResponse.json({ success: true });
    }
  } catch {
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}

// GET /api/classes/[id] - 获取班级详情和成员列表
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: classId } = await params;

    // 获取班级信息
    const { data: classInfo, error } = await supabase
      .from('classes')
      .select('id, name, invite_code, created_at, teacher_id, users(name, teacher_code, avatar_url)')
      .eq('id', classId)
      .single();

    if (error || !classInfo) {
      return NextResponse.json({ error: '班级不存在' }, { status: 404 });
    }

    // 获取成员列表
    const { data: members } = await supabase
      .from('class_members')
      .select('user_id, joined_at, users(name, avatar_url)')
      .eq('class_id', classId);

    return NextResponse.json({
      class: classInfo,
      members: members || [],
    });
  } catch {
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}
