import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/storage/database/supabase-client';
import { execFile } from 'child_process';
import { promisify } from 'util';
import path from 'path';

const execFileAsync = promisify(execFile);

// 邮箱格式校验
function isValidEmail(email: string): boolean {
  const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  return emailRegex.test(email);
}

async function sendEmailViaScript(email: string, code: string, type: string): Promise<{ status: string; message: string; code?: string }> {
  const scriptPath = path.join(process.cwd(), 'scripts', 'send_verify_email.py');
  try {
    const { stdout } = await execFileAsync('python3', [scriptPath, email, code, type], { timeout: 30000 });
    const result = JSON.parse(stdout.trim());
    return result;
  } catch {
    return { status: 'error', message: '邮件发送脚本执行失败', code: 'SCRIPT_ERROR' };
  }
}

// POST /api/verify-code - 发送验证码 或 验证验证码
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { action, email, code } = body;

    if (!email) {
      return NextResponse.json({ error: '缺少邮箱' }, { status: 400 });
    }

    // 邮箱格式校验
    if (!isValidEmail(email)) {
      return NextResponse.json({ error: '邮箱格式不正确' }, { status: 400 });
    }

    if (action === 'send') {
      // 频率限制：检查该邮箱最近1分钟内是否已发送验证码
      const oneMinuteAgo = new Date(Date.now() - 60 * 1000).toISOString();
      const { data: recentCodes } = await supabase
        .from('verification_codes')
        .select('id, created_at')
        .eq('email', email)
        .gte('created_at', oneMinuteAgo)
        .limit(1);

      if (recentCodes && recentCodes.length > 0) {
        return NextResponse.json({ error: '发送太频繁，请1分钟后再试' }, { status: 429 });
      }

      // 生成6位数字验证码
      const verifyCode = String(Math.floor(100000 + Math.random() * 900000));
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5分钟有效
      const type = body.type || 'reset_password'; // 支持 reset_password / register

      // 删除该邮箱之前的未使用验证码
      const { error: deleteError } = await supabase
        .from('verification_codes')
        .delete()
        .eq('email', email)
        .is('used_at', null);

      if (deleteError) {
        console.error('清理旧验证码失败:', deleteError);
      }

      // 插入新验证码
      const { error: insertError } = await supabase
        .from('verification_codes')
        .insert({
          email,
          code: verifyCode,
          type,
          expires_at: expiresAt.toISOString(),
        });

      if (insertError) {
        return NextResponse.json({ error: '发送验证码失败' }, { status: 500 });
      }

      // 尝试通过邮件集成发送邮件
      const emailResult = await sendEmailViaScript(email, verifyCode, type);

      if (emailResult.status === 'success') {
        // 邮件发送成功，不返回验证码
        return NextResponse.json({
          success: true,
          message: `验证码已发送至 ${email}`,
        });
      } else {
        // 邮件未发送成功（未配置SMTP或发送失败），将验证码返回前端显示
        console.log(`[VERIFY] 验证码: ${verifyCode} -> ${email} (邮件未发送: ${emailResult.message})`);
        return NextResponse.json({
          success: true,
          message: '验证码已生成（邮件服务未配置，请查看页面显示）',
          dev_code: verifyCode,
        });
      }

    } else if (action === 'verify') {
      // 验证验证码
      if (!code) {
        return NextResponse.json({ error: '缺少验证码' }, { status: 400 });
      }

      const { data: record, error: fetchError } = await supabase
        .from('verification_codes')
        .select('id, code, expires_at, used_at')
        .eq('email', email)
        .eq('code', code)
        .is('used_at', null)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (fetchError) {
        return NextResponse.json({ error: '验证失败' }, { status: 500 });
      }

      if (!record) {
        return NextResponse.json({ error: '验证码错误' }, { status: 400 });
      }

      if (new Date(record.expires_at) < new Date()) {
        return NextResponse.json({ error: '验证码已过期，请重新获取' }, { status: 400 });
      }

      // 标记验证码为已使用
      await supabase
        .from('verification_codes')
        .update({ used_at: new Date().toISOString() })
        .eq('id', record.id);

      return NextResponse.json({
        success: true,
        message: '验证成功',
        verified: true,
      });

    } else {
      return NextResponse.json({ error: '无效的action参数' }, { status: 400 });
    }

  } catch (err) {
    console.error('验证码处理失败:', err);
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}
