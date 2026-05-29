#!/usr/bin/env python3
"""发送验证码邮件脚本，供 Node.js 后端调用"""
import sys
import json
import smtplib
import ssl
import time
from email.mime.text import MIMEText
from email.header import Header
from email.utils import formataddr, formatdate, make_msgid

def send_verify_email(to_email: str, code: str, code_type: str = "register") -> dict:
    """发送验证码邮件
    
    Args:
        to_email: 收件人邮箱
        code: 验证码
        code_type: 类型 register/reset_password
    
    Returns:
        发送结果字典
    """
    try:
        # 优先从环境变量读取网易163邮箱配置
        import os
        smtp_server = os.environ.get("SMTP_SERVER", "smtp.163.com")
        smtp_port = int(os.environ.get("SMTP_PORT", "465"))
        account = os.environ.get("SMTP_ACCOUNT", "")
        auth_code = os.environ.get("SMTP_AUTH_CODE", "")
        
        if not account or not auth_code:
            # 环境变量未配置，尝试从集成获取
            from coze_workload_identity import Client
            client = Client()
            email_credential = client.get_integration_credential("integration-email-imap-smtp")
            config = json.loads(email_credential)
            smtp_server = config.get("smtp_server", smtp_server)
            smtp_port = int(config.get("smtp_port", smtp_port))
            account = config.get("account", account)
            auth_code = config.get("auth_code", auth_code)
            client.close()
        
        if not account or not auth_code:
            return {"status": "error", "message": "邮件服务未配置：请设置环境变量 SMTP_ACCOUNT 和 SMTP_AUTH_CODE", "code": "NO_SMTP_CONFIG"}
        
    except Exception as e:
        return {"status": "error", "message": f"邮件服务未配置: {str(e)}", "code": "NO_SMTP_CONFIG"}
    
    type_label = "注册" if code_type == "register" else "重置密码"
    subject = f"DDL管理 - {type_label}验证码"
    
    html_content = f"""
    <div style="max-width:480px;margin:0 auto;padding:32px 24px;font-family:'Noto Sans SC','Helvetica Neue',Arial,sans-serif;background:#f8fafc;border-radius:12px;">
      <div style="background:#ffffff;border-radius:12px;padding:32px 24px;box-shadow:0 1px 3px rgba(0,0,0,0.08);">
        <h2 style="margin:0 0 8px;font-size:20px;color:#1e1e2e;font-weight:600;">DDL截止日期管理</h2>
        <p style="margin:0 0 24px;font-size:14px;color:#64748b;">{type_label}验证码</p>
        <div style="background:#fef3c7;border:2px dashed #f59e0b;border-radius:8px;padding:20px;text-align:center;margin-bottom:24px;">
          <span style="font-size:36px;font-weight:700;letter-spacing:8px;color:#1e1e2e;font-family:'Inter',monospace;">{code}</span>
        </div>
        <p style="margin:0 0 12px;font-size:14px;color:#374151;">验证码5分钟内有效，请勿泄露给他人。</p>
        <p style="margin:0;font-size:12px;color:#94a3b8;">如非本人操作，请忽略此邮件。</p>
      </div>
      <p style="margin:16px 0 0;text-align:center;font-size:11px;color:#94a3b8;">DDL截止日期管理应用</p>
    </div>
    """
    
    msg = MIMEText(html_content, "html", "utf-8")
    msg["From"] = formataddr(("DDL管理", account))
    msg["To"] = to_email
    msg["Subject"] = Header(subject, "utf-8")
    msg["Date"] = formatdate(localtime=True)
    msg["Message-ID"] = make_msgid()
    
    ctx = ssl.create_default_context()
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    
    attempts = 3
    last_err = None
    for i in range(attempts):
        try:
            with smtplib.SMTP_SSL(smtp_server, smtp_port, context=ctx, timeout=30) as server:
                server.ehlo()
                server.login(account, auth_code)
                server.sendmail(account, [to_email], msg.as_string())
                server.quit()
            return {"status": "success", "message": f"验证码已发送至 {to_email}"}
        except (smtplib.SMTPServerDisconnected, smtplib.SMTPConnectError, smtplib.SMTPDataError, smtplib.SMTPHeloError, ssl.SSLError, OSError) as e:
            last_err = e
            time.sleep(1 * (i + 1))
    
    error_detail = str(last_err) if last_err else "未知错误"
    return {"status": "error", "message": f"邮件发送失败: {error_detail}"}


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print(json.dumps({"status": "error", "message": "用法: send_verify_email.py <email> <code> [type]"}))
        sys.exit(1)
    
    to_email = sys.argv[1]
    code = sys.argv[2]
    code_type = sys.argv[3] if len(sys.argv) > 3 else "register"
    
    result = send_verify_email(to_email, code, code_type)
    print(json.dumps(result, ensure_ascii=False))
