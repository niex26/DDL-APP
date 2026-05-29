import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/storage/database/supabase-client';
import { createHash } from 'crypto';

function hashPassword(password: string): string {
  return createHash('sha256').update(password + '_ddl_salt_2025').digest('hex');
}

function generateTeacherCode(): string {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

// 邮箱格式校验
function isValidEmail(email: string): boolean {
  const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  return emailRegex.test(email);
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { action } = body;

    // ==================== VALIDATE ====================
    // 部署清库后验证本地缓存的用户是否仍存在
    if (action === 'validate') {
      const { user_id, email } = body;
      if (!user_id || !email) {
        return NextResponse.json({ valid: false });
      }
      const { data: user, error } = await supabase
        .from('users')
        .select('id, email')
        .eq('id', user_id)
        .eq('email', email)
        .single();
      if (error || !user) {
        return NextResponse.json({ valid: false });
      }
      return NextResponse.json({ valid: true });
    }

    // ==================== LOGIN ====================
    if (action === 'login') {
      const { email, password, teacher_code } = body;
      if (!email || !password) {
        return NextResponse.json({ error: '邮箱和密码不能为空' }, { status: 400 });
      }

      // 邮箱格式校验
      if (!isValidEmail(email)) {
        return NextResponse.json({ error: '邮箱格式不正确' }, { status: 400 });
      }

      // 先查邮箱对应的用户
      const { data: user, error } = await supabase
        .from('users')
        .select()
        .eq('email', email)
        .single();

      if (error || !user) {
        return NextResponse.json({ error: '邮箱或密码错误' }, { status: 401 });
      }

      // 老师登录需要验证 teacher_code
      if (user.role === 'teacher') {
        if (!teacher_code) {
          return NextResponse.json({ error: '老师登录需要输入老师ID', need_teacher_code: true }, { status: 400 });
        }
        if (user.teacher_code !== teacher_code.toUpperCase()) {
          return NextResponse.json({ error: '邮箱、密码或老师ID错误' }, { status: 401 });
        }
      }

      // 验证密码
      if (user.password !== hashPassword(password)) {
        return NextResponse.json({ error: '邮箱或密码错误' }, { status: 401 });
      }

      const { password: _, ...safeUser } = user;
      return NextResponse.json({ user: safeUser });
    }

    // ==================== REGISTER ====================
    if (action === 'register') {
      const { name, email, password, role = 'student', verify_code } = body;

      if (!name || !email || !password) {
        return NextResponse.json({ error: '姓名、邮箱和密码不能为空' }, { status: 400 });
      }

      // 邮箱格式校验
      if (!isValidEmail(email)) {
        return NextResponse.json({ error: '邮箱格式不正确' }, { status: 400 });
      }

      if (password.length < 6) {
        return NextResponse.json({ error: '密码至少6位' }, { status: 400 });
      }

      // 验证邮箱验证码
      if (!verify_code) {
        return NextResponse.json({ error: '请输入邮箱验证码' }, { status: 400 });
      }

      const { data: codeRecord, error: codeError } = await supabase
        .from('verification_codes')
        .select('id, code, expires_at, used_at')
        .eq('email', email)
        .eq('code', verify_code)
        .eq('type', 'register')
        .is('used_at', null)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (codeError || !codeRecord) {
        return NextResponse.json({ error: '验证码错误' }, { status: 400 });
      }

      if (new Date(codeRecord.expires_at) < new Date()) {
        return NextResponse.json({ error: '验证码已过期，请重新获取' }, { status: 400 });
      }

      // 标记验证码为已使用
      await supabase
        .from('verification_codes')
        .update({ used_at: new Date().toISOString() })
        .eq('id', codeRecord.id);

      // Check if email already exists
      const { data: byEmail } = await supabase
        .from('users')
        .select('id')
        .eq('email', email)
        .single();

      if (byEmail) {
        return NextResponse.json({ error: '该邮箱已被注册，请直接登录' }, { status: 409 });
      }

      // Create new user (names can be duplicated)
      const userData: Record<string, unknown> = {
        name,
        email,
        password: hashPassword(password),
        role,
      };

      let teacherCode = '';

      if (role === 'teacher') {
        let code = generateTeacherCode();
        let attempts = 0;
        while (attempts < 10) {
          const { data: existing } = await supabase
            .from('users')
            .select('id')
            .eq('teacher_code', code)
            .single();
          if (!existing) break;
          code = generateTeacherCode();
          attempts++;
        }
        userData.teacher_code = code;
        teacherCode = code;
      }

      const { data, error } = await supabase
        .from('users')
        .insert(userData)
        .select()
        .single();

      if (error) {
        if (error.message.includes('users_email_unique') || error.message.includes('email')) {
          return NextResponse.json({ error: '该邮箱已被注册，请直接登录' }, { status: 409 });
        }
        return NextResponse.json({ error: '注册失败: ' + error.message }, { status: 500 });
      }

      const { password: _pw, ...safeData } = data as Record<string, unknown>;
      return NextResponse.json({ user: safeData, teacher_code: teacherCode || undefined });
    }

    // ==================== RESET PASSWORD ====================
    if (action === 'reset-password') {
      const { email, newPassword, verify_code } = body;

      if (!email || !newPassword) {
        return NextResponse.json({ error: '邮箱和新密码不能为空' }, { status: 400 });
      }

      // 邮箱格式校验
      if (!isValidEmail(email)) {
        return NextResponse.json({ error: '邮箱格式不正确' }, { status: 400 });
      }

      if (newPassword.length < 6) {
        return NextResponse.json({ error: '密码至少6位' }, { status: 400 });
      }

      // 验证邮箱验证码
      if (!verify_code) {
        return NextResponse.json({ error: '请输入邮箱验证码' }, { status: 400 });
      }

      const { data: resetCode, error: resetCodeError } = await supabase
        .from('verification_codes')
        .select('id, code, expires_at, used_at')
        .eq('email', email)
        .eq('type', 'reset_password')
        .eq('code', verify_code)
        .is('used_at', null)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (resetCodeError || !resetCode) {
        return NextResponse.json({ error: '验证码错误' }, { status: 400 });
      }

      if (new Date(resetCode.expires_at) < new Date()) {
        return NextResponse.json({ error: '验证码已过期，请重新获取' }, { status: 400 });
      }

      // 标记验证码为已使用
      await supabase
        .from('verification_codes')
        .update({ used_at: new Date().toISOString() })
        .eq('id', resetCode.id);

      // Check if user exists
      const { data: user, error: findError } = await supabase
        .from('users')
        .select('id')
        .eq('email', email)
        .single();

      if (findError || !user) {
        // Don't reveal whether email exists for security
        return NextResponse.json({ success: true, message: '如果该邮箱已注册，密码已重置' });
      }

      // Update password
      const { error: updateError } = await supabase
        .from('users')
        .update({ password: hashPassword(newPassword) })
        .eq('id', user.id);

      if (updateError) {
        return NextResponse.json({ error: '重置密码失败，请稍后重试' }, { status: 500 });
      }

      return NextResponse.json({ success: true, message: '密码重置成功' });
    }

    // ==================== DELETE ACCOUNT ====================
    if (action === 'delete-account') {
      const { user_id, password } = body;

      if (!user_id || !password) {
        return NextResponse.json({ error: '请提供用户ID和密码' }, { status: 400 });
      }

      // 验证用户存在且密码正确
      const { data: user, error: findError } = await supabase
        .from('users')
        .select('id, role, password')
        .eq('id', user_id)
        .maybeSingle();

      if (findError) {
        console.error('[注销] 查询用户失败:', findError.message);
        return NextResponse.json({ error: '查询用户失败' }, { status: 500 });
      }
      if (!user) {
        return NextResponse.json({ error: '用户不存在' }, { status: 404 });
      }

      const hashedInput = hashPassword(password);
      if (user.password !== hashedInput) {
        return NextResponse.json({ error: '密码错误' }, { status: 401 });
      }

      // 1. 删除评分
      const { error: e1 } = await supabase.from('ddl_ratings').delete().eq('user_id', user_id);
      if (e1) console.error('[注销] 删除评分失败:', e1.message);

      // 2. 删除评论
      const { error: e2 } = await supabase.from('comments').delete().eq('user_id', user_id);
      if (e2) console.error('[注销] 删除评论失败:', e2.message);

      // 3. 删除通知
      const { error: e3 } = await supabase.from('notifications').delete().eq('user_id', user_id);
      if (e3) console.error('[注销] 删除通知失败:', e3.message);

      // 4. 删除订阅
      const { error: e4 } = await supabase.from('ddl_subscriptions').delete().eq('user_id', user_id);
      if (e4) console.error('[注销] 删除订阅失败:', e4.message);

      // 5. 删除班级成员关系
      const { error: e5 } = await supabase.from('class_members').delete().eq('user_id', user_id);
      if (e5) console.error('[注销] 删除班级成员失败:', e5.message);

      // 6. 处理老师创建的公有DDL：删除这些DDL的关联数据后删除DDL
      const { data: teacherDdls } = await supabase
        .from('ddls')
        .select('id')
        .eq('created_by', user_id);

      if (teacherDdls && teacherDdls.length > 0) {
        const ddlIds = teacherDdls.map((d: { id: string }) => d.id);

        // 删除这些DDL的关联数据
        for (const ddlId of ddlIds) {
          const { error: er1 } = await supabase.from('ddl_ratings').delete().eq('ddl_id', ddlId);
          if (er1) console.error('[注销] 删除DDL评分失败:', ddlId, er1.message);
          const { error: er2 } = await supabase.from('comments').delete().eq('ddl_id', ddlId);
          if (er2) console.error('[注销] 删除DDL评论失败:', ddlId, er2.message);
          const { error: er3 } = await supabase.from('notifications').delete().eq('ddl_id', ddlId);
          if (er3) console.error('[注销] 删除DDL通知失败:', ddlId, er3.message);
          const { error: er4 } = await supabase.from('ddl_subscriptions').delete().eq('ddl_id', ddlId);
          if (er4) console.error('[注销] 删除DDL订阅失败:', ddlId, er4.message);
        }
      }

      // 删除用户创建的DDL
      const { error: e6 } = await supabase.from('ddls').delete().eq('created_by', user_id);
      if (e6) console.error('[注销] 删除DDL失败:', e6.message);

      // 7. 处理老师的班级：解散（删除成员后删除班级）
      if (user.role === 'teacher') {
        const { data: teacherClasses } = await supabase
          .from('classes')
          .select('id')
          .eq('teacher_id', user_id);

        if (teacherClasses && teacherClasses.length > 0) {
          for (const cls of teacherClasses) {
            const { error: ec1 } = await supabase.from('class_members').delete().eq('class_id', cls.id);
            if (ec1) console.error('[注销] 删除班级成员失败:', cls.id, ec1.message);
          }
          const { error: ec2 } = await supabase.from('classes').delete().eq('teacher_id', user_id);
          if (ec2) console.error('[注销] 删除班级失败:', ec2.message);
        }
      }

      // 8. 最后删除用户
      const { error: deleteError } = await supabase
        .from('users')
        .delete()
        .eq('id', user_id);

      if (deleteError) {
        return NextResponse.json({ error: '注销失败，请稍后重试' }, { status: 500 });
      }

      return NextResponse.json({ success: true, message: '账号已注销' });
    }

    return NextResponse.json({ error: '无效操作，需指定 action: login / register / reset-password / delete-account' }, { status: 400 });
  } catch (err) {
    console.error('[auth POST] 未知异常:', err);
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: '服务器错误: ' + message }, { status: 500 });
  }
}

// PUT - 更新用户设置
export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();
    const { user_id, name } = body;

    if (!user_id) {
      return NextResponse.json({ error: '请提供用户ID' }, { status: 400 });
    }

    const updateData: Record<string, unknown> = {};
    if (name !== undefined) updateData.name = name;

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ error: '没有需要更新的字段' }, { status: 400 });
    }

    const { data, error } = await supabase
      .from('users')
      .update(updateData)
      .eq('id', user_id)
      .select('id, name, email, role, default_reminder_days, default_reminder_hours, teacher_code')
      .single();

    if (error) {
      return NextResponse.json({ error: '更新失败: ' + error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, user: data });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    return NextResponse.json({ error: '服务器错误: ' + message }, { status: 500 });
  }
}
