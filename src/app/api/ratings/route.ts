import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/storage/database/supabase-client';

// GET /api/ratings?ddl_id=xxx - 获取评分详情
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const ddl_id = searchParams.get('ddl_id');
    const user_id = searchParams.get('user_id');

    if (!ddl_id) {
      return NextResponse.json({ error: 'ddl_id 参数必填' }, { status: 400 });
    }

    // Get all ratings for this DDL
    const { data: ratings, error } = await supabase
      .from('ddl_ratings')
      .select('score, user_id, users(name)')
      .eq('ddl_id', ddl_id)
      .order('created_at', { ascending: false });

    if (error) {
      return NextResponse.json({ error: '获取评分失败: ' + error.message }, { status: 500 });
    }

    // Calculate distribution (1.0-5.0 with 0.1 precision)
    const distribution: Record<string, number> = {};
    for (let i = 1; i <= 5; i++) {
      distribution[i.toString()] = 0;
    }

    let totalScore = 0;
    let count = 0;
    for (const r of ratings || []) {
      const score = parseFloat(r.score);
      totalScore += score;
      count++;
      const bucket = Math.floor(score).toString();
      if (distribution[bucket] !== undefined) {
        distribution[bucket]++;
      }
    }

    const avg = count > 0 ? Math.round((totalScore / count) * 10) / 10 : 0;

    // Get current user's rating
    let myRating = null;
    if (user_id) {
      const { data: userRating } = await supabase
        .from('ddl_ratings')
        .select('score')
        .eq('ddl_id', ddl_id)
        .eq('user_id', user_id)
        .single();
      myRating = userRating ? parseFloat(userRating.score) : null;
    }

    return NextResponse.json({
      avg,
      count,
      distribution,
      my_rating: myRating,
      ratings: ratings || [],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    return NextResponse.json({ error: '获取评分失败: ' + message }, { status: 500 });
  }
}

// POST /api/ratings - 评分（仅公有DDL，1.0-5.0）
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { ddl_id, user_id, score } = body;

    if (!ddl_id || !user_id || score === undefined) {
      return NextResponse.json({ error: 'DDL ID、用户ID和评分不能为空' }, { status: 400 });
    }

    const numScore = parseFloat(score);
    if (isNaN(numScore) || numScore < 1.0 || numScore > 5.0) {
      return NextResponse.json({ error: '评分范围 1.0 - 5.0' }, { status: 400 });
    }

    // 评分精度校验：只允许0.5步长（1.0, 1.5, 2.0, ...5.0）
    const roundedScore = Math.round(numScore * 2) / 2;
    if (Math.abs(numScore - roundedScore) > 0.01) {
      return NextResponse.json({ error: '评分只支持0.5步长（如1.0, 1.5, 2.0...5.0）' }, { status: 400 });
    }

    // Check if DDL is public and get class_id
    const { data: ddl } = await supabase
      .from('ddls')
      .select('is_public, class_id, created_by')
      .eq('id', ddl_id)
      .single();

    if (!ddl?.is_public) {
      return NextResponse.json({ error: '私有DDL不可评分' }, { status: 403 });
    }

    // 验证评分者是否是该DDL所属班级的成员（或DDL创建者）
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
          return NextResponse.json({ error: '只有班级成员可以评分' }, { status: 403 });
        }
      }
    }

    const { data, error } = await supabase
      .from('ddl_ratings')
      .upsert({
        ddl_id,
        user_id,
        score: numScore.toFixed(1),
      }, { onConflict: 'ddl_id,user_id' })
      .select()
      .single();

    if (error) {
      return NextResponse.json({ error: '评分失败: ' + error.message }, { status: 500 });
    }

    return NextResponse.json({ rating: data });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    return NextResponse.json({ error: '评分失败: ' + message }, { status: 500 });
  }
}
