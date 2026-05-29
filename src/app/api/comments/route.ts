import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/storage/database/supabase-client';

// XSS过滤：移除HTML标签，转义特殊字符
function sanitizeContent(content: string): string {
  return content
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .trim();
}

// GET /api/comments?ddl_id=xxx - 获取评论
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const ddl_id = searchParams.get('ddl_id');

    if (!ddl_id) {
      return NextResponse.json({ error: 'ddl_id 参数必填' }, { status: 400 });
    }

    const { data, error } = await supabase
      .from('comments')
      .select('*, users!comments_user_id_fkey(name, role, avatar_url)')
      .eq('ddl_id', ddl_id)
      .order('created_at', { ascending: true });

    if (error) {
      return NextResponse.json({ error: '获取评论失败: ' + error.message }, { status: 500 });
    }

    // Enrich comments with reply_to_user info (the author of the parent comment)
    const comments = data || [];
    const parentIds = [...new Set(comments.map((c: { parent_id: string | null }) => c.parent_id).filter(Boolean))];
    let parentAuthorMap: Record<string, { name: string }> = {};

    if (parentIds.length > 0) {
      const { data: parentComments } = await supabase
        .from('comments')
        .select('id, users!comments_user_id_fkey(name)')
        .in('id', parentIds);

      if (parentComments) {
        for (const pc of parentComments) {
          parentAuthorMap[pc.id] = { name: (pc.users as unknown as { name: string }).name };
        }
      }
    }

    const enrichedComments = comments.map((c: { parent_id: string | null } & Record<string, unknown>) => ({
      ...c,
      reply_to_user: c.parent_id ? (parentAuthorMap[c.parent_id] || null) : null,
    }));

    return NextResponse.json({ comments: enrichedComments });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    return NextResponse.json({ error: '获取评论失败: ' + message }, { status: 500 });
  }
}

// POST /api/comments - 发表评论（仅公有DDL）
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { ddl_id, user_id, content, parent_id } = body;

    if (!ddl_id || !user_id || !content) {
      return NextResponse.json({ error: 'DDL ID、用户ID和评论内容不能为空' }, { status: 400 });
    }

    // 评论内容XSS过滤
    const sanitizedContent = sanitizeContent(content);
    if (!sanitizedContent) {
      return NextResponse.json({ error: '评论内容不能为空' }, { status: 400 });
    }

    // 内容长度限制
    if (sanitizedContent.length > 500) {
      return NextResponse.json({ error: '评论内容不能超过500字' }, { status: 400 });
    }

    // Check if DDL is public
    const { data: ddl } = await supabase
      .from('ddls')
      .select('is_public, title, created_by, class_id')
      .eq('id', ddl_id)
      .single();

    if (!ddl?.is_public) {
      return NextResponse.json({ error: '私有DDL不可评论' }, { status: 403 });
    }

    // 验证评论者是否是该DDL所属班级的成员（或DDL创建者）
    if (ddl.class_id) {
      const isCreator = ddl.created_by === user_id;
      if (!isCreator) {
        const { data: membership } = await supabase
          .from('class_members')
          .select('user_id')
          .eq('class_id', ddl.class_id)
          .eq('user_id', user_id)
          .maybeSingle();

        // 也检查是否是该班级的老师
        let isTeacherOfClass = false;
        if (!membership) {
          const { data: classInfo } = await supabase
            .from('classes')
            .select('teacher_id')
            .eq('id', ddl.class_id)
            .single();
          isTeacherOfClass = classInfo?.teacher_id === user_id;
        }

        if (!membership && !isTeacherOfClass) {
          return NextResponse.json({ error: '只有班级成员可以评论' }, { status: 403 });
        }
      }
    }

    const { data, error } = await supabase
      .from('comments')
      .insert({ ddl_id, user_id, content: sanitizedContent, parent_id: parent_id || null })
      .select('*, users(name, role, avatar_url)')
      .single();

    if (error) {
      return NextResponse.json({ error: '发表评论失败: ' + error.message }, { status: 500 });
    }

    // Notify DDL creator
    if (ddl.created_by !== user_id) {
      await supabase.from('notifications').insert({
        user_id: ddl.created_by,
        ddl_id,
        type: 'comment',
        message: `你的DDL "${ddl.title}" 收到了新评论`,
      });
    }

    // Notify parent comment author
    if (parent_id) {
      const { data: parentComment } = await supabase
        .from('comments')
        .select('user_id')
        .eq('id', parent_id)
        .single();
      if (parentComment && parentComment.user_id !== user_id) {
        await supabase.from('notifications').insert({
          user_id: parentComment.user_id,
          ddl_id,
          type: 'comment',
          message: `有人回复了你的评论`,
        });
      }
    }

    return NextResponse.json({ comment: data });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    return NextResponse.json({ error: '发表评论失败: ' + message }, { status: 500 });
  }
}
