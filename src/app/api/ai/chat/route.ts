import { NextRequest } from 'next/server';
import { supabase } from '@/storage/database/supabase-client';
import { LLMClient, Config, HeaderUtils } from 'coze-coding-dev-sdk';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { message, user_id, conversation_history = [] } = body;

    if (!message || !user_id) {
      return new Response(JSON.stringify({ error: '消息和用户ID不能为空' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // ====== 获取用户上下文 ======
    const { data: userInfo } = await supabase
      .from('users')
      .select('name, role, teacher_code, default_reminder_days, default_reminder_hours')
      .eq('id', user_id)
      .single();

    const { data: privateDdls } = await supabase
      .from('ddls')
      .select('id, title, deadline, course_name, priority, description, is_public')
      .eq('created_by', user_id);

    const { data: subscriptions } = await supabase
      .from('ddl_subscriptions')
      .select('ddl_id, is_completed, reminder_days_before, reminder_hours_before, ddls(id, title, deadline, course_name, priority, description, is_public, class_id)')
      .eq('user_id', user_id);

    // 构建DDL列表上下文
    const myPrivateDdls = (privateDdls || []).filter((d: { is_public: boolean }) => !d.is_public);
    const myPublicSubscriptions = (subscriptions || []).filter((s: Record<string, unknown>) => {
      const ddlArr = s.ddls as unknown;
      const ddl = Array.isArray(ddlArr) ? ddlArr[0] as Record<string, unknown> : ddlArr as Record<string, unknown> | null;
      return ddl && ddl.is_public === true;
    });

    const ddlContext = [
      ...myPrivateDdls.map((d: { id: string; title: string; deadline: string; course_name: string | null; priority: string; description: string | null }) => {
        const isExpired = new Date(d.deadline) < new Date();
        return `[私有] [${isExpired ? '已过期' : '进行中'}] "${d.title}" (ID: ${d.id}) | 课程: ${d.course_name || '无'} | 截止: ${d.deadline} | 优先级: ${d.priority}${d.description ? ` | 描述: ${d.description}` : ''}`;
      }),
      ...myPublicSubscriptions.map((s: Record<string, unknown>) => {
        const ddlArr = s.ddls as unknown;
        const ddl = (Array.isArray(ddlArr) ? ddlArr[0] : ddlArr) as Record<string, unknown>;
        const isExpired = new Date(ddl.deadline as string) < new Date();
        return `[公有] [${isExpired ? '已过期' : '进行中'}]${s.is_completed ? '[已完成]' : ''} "${ddl.title}" (ID: ${ddl.id}) | 课程: ${ddl.course_name || '无'} | 截止: ${ddl.deadline} | 优先级: ${ddl.priority}`;
      }),
    ].join('\n');

    // 获取老师班级信息
    let classContext = '';
    if (userInfo?.role === 'teacher') {
      const { data: teacherClasses } = await supabase
        .from('classes')
        .select('id, name, invite_code')
        .eq('teacher_id', user_id);
      classContext = (teacherClasses || []).map((c: { id: string; name: string; invite_code: string }) =>
        `- ${c.name} (ID: ${c.id}, 邀请码: ${c.invite_code})`
      ).join('\n') || '暂无班级';
    } else {
      const { data: classMembers } = await supabase
        .from('class_members')
        .select('classes(id, name, users(name))')
        .eq('user_id', user_id);
      classContext = (classMembers || []).map((cm: Record<string, unknown>) => {
        const cls = cm.classes as Record<string, unknown>;
        const teacher = cls.users as Record<string, unknown>;
        return `- ${cls.name} (老师: ${teacher?.name || '未知'})`;
      }).join('\n') || '暂无班级';
    }

    // 公有DDL列表（学生可见的）
    let publicDdlContext = '';
    if (userInfo?.role === 'student') {
      const { data: memberships } = await supabase
        .from('class_members')
        .select('class_id')
        .eq('user_id', user_id);
      const classIds = (memberships || []).map((m: { class_id: string }) => m.class_id);
      if (classIds.length > 0) {
        const subscribedIds = new Set(myPublicSubscriptions.map((s: { ddl_id: string }) => s.ddl_id));
        const { data: publicDdls } = await supabase
          .from('ddls')
          .select('id, title, deadline, course_name, priority')
          .eq('is_public', true)
          .eq('is_published', true)
          .in('class_id', classIds);
        publicDdlContext = (publicDdls || []).map((d: { id: string; title: string; deadline: string; course_name: string | null; priority: string }) => {
          const sub = subscribedIds.has(d.id) ? '[已订阅]' : '[未订阅]';
          return `${sub} "${d.title}" (ID: ${d.id}) | 课程: ${d.course_name || '无'} | 截止: ${d.deadline} | 优先级: ${d.priority}`;
        }).join('\n') || '暂无';
      }
    }

    const roleLabel = userInfo?.role === 'teacher' ? '老师' : '学生';

    // ====== 第一步：意图识别 ======
    const intentPrompt = `你是一个DDL管理助手的意图识别模块。分析用户消息，判断用户是否想要执行操作。

当前用户：${userInfo?.name || '未知'}（${roleLabel}）
${userInfo?.teacher_code ? `老师编号: ${userInfo.teacher_code}` : ''}

用户的DDL列表：
${ddlContext || '暂无DDL'}

${userInfo?.role === 'teacher' ? `老师的班级：\n${classContext}` : `学生的班级：\n${classContext}`}

${publicDdlContext ? `可订阅的公有DDL：\n${publicDdlContext}` : ''}

可用操作及权限：
1. create_private_ddl - 创建私有DDL（老师/学生均可）
   参数: title(必填), deadline(必填,ISO格式), course_name, priority(normal/high/medium/low), description, reminder_times(数组,默认提前1天)
2. create_public_ddl - 发布公有DDL（仅老师）
   参数: title(必填), deadline(必填), course_name, priority, description, class_id(必填), reminder_times
3. subscribe_ddl - 订阅公有DDL（仅学生）
   参数: ddl_id 或 title(按标题搜索)
4. unsubscribe_ddl - 取消订阅公有DDL（仅学生）
   参数: ddl_id
5. delete_private_ddl - 删除私有DDL（老师/学生均可，仅删除自己创建的私有DDL）
   参数: ddl_id 或 title
6. delete_public_ddl - 删除公有DDL（仅老师，删除自己发布的）
   参数: ddl_id
7. complete_ddl - 标记DDL完成
   参数: ddl_id
8. uncomplete_ddl - 取消DDL完成
   参数: ddl_id
9. search_ddl - 搜索DDL
   参数: keyword, type(my/public)
10. update_private_ddl - 更新私有DDL（仅私有DDL可更新）
    参数: ddl_id, title, deadline, course_name, priority, description

如果用户只是询问/查询，不需要执行操作，返回空action。
如果用户想要执行操作，返回对应的action和从消息中提取的参数。

严格以JSON格式回复，不要有任何其他内容：
{"action": "操作名", "params": {参数对象}}

如果不需要执行操作：
{"action": null, "params": {}}`;

    const config = new Config();
    const customHeaders = HeaderUtils.extractForwardHeaders(request.headers);
    const intentClient = new LLMClient(config, customHeaders);

    let actionResult: { action: string | null; params: Record<string, unknown> } = { action: null, params: {} };

    try {
      const intentResponse = await intentClient.invoke(
        [
          { role: 'system', content: intentPrompt },
          ...conversation_history.slice(-4).map((msg: { role: string; content: string }) => ({
            role: msg.role as 'user' | 'assistant',
            content: msg.content,
          })),
          { role: 'user', content: message },
        ],
        { model: 'doubao-seed-2-0-lite-260215', temperature: 0.1 }
      );

      const intentText = intentResponse.content.trim();
      // 尝试解析JSON
      const jsonMatch = intentText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (parsed.action) {
          actionResult = { action: parsed.action, params: parsed.params || {} };
        }
      }
    } catch {
      // 意图识别失败不影响正常对话
    }

    // ====== 第二步：如果检测到操作意图，先执行操作 ======
    let actionFeedback = '';
    if (actionResult.action) {
      try {
        const actionResponse = await fetch(new URL('/api/ai/action', request.url).href, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: actionResult.action,
            params: actionResult.params,
            user_id,
            user_role: userInfo?.role,
          }),
        });
        const actionData = await actionResponse.json();
        if (actionData.success) {
          actionFeedback = `\n\n[操作结果] 执行成功: ${JSON.stringify(actionData.data)}`;
        } else {
          actionFeedback = `\n\n[操作结果] 执行失败: ${actionData.error}${actionData.hint ? ` (${actionData.hint})` : ''}`;
        }
      } catch {
        actionFeedback = '\n\n[操作结果] 操作执行异常，请稍后重试';
      }
    }

    // ====== 第三步：流式生成回复 ======
    const chatPrompt = `你是一个DDL管理助手，帮助${roleLabel}规划日程和管理截止日期。你的回答要简洁、实用、有温度。

当前用户：${userInfo?.name || '未知'}（${roleLabel}）
${userInfo?.teacher_code ? `老师编号: ${userInfo.teacher_code}` : ''}

${userInfo?.role === 'teacher' ? `老师的班级：\n${classContext}` : `学生的班级：\n${classContext}`}

用户的DDL列表：
${ddlContext || '暂无DDL'}

${publicDdlContext ? `可订阅的公有DDL：\n${publicDdlContext}` : ''}

权限说明：
- 学生：可以创建/删除/修改私有DDL，可以订阅/取消订阅公有DDL，可以标记完成，不能发布公有DDL
- 老师：可以创建私有DDL和公有DDL，可以删除自己发布的公有DDL，不能修改公有DDL的截止时间

${actionResult.action ? `你刚刚为用户执行了操作「${actionResult.action}」，请根据操作结果向用户简短说明，如果成功告诉用户已完成，如果失败告诉用户原因和建议。` : '你可以引导用户通过快捷按钮或对话来执行操作（如发布DDL、订阅DDL等），也可以直接回答问题。如果用户想要执行操作但缺少信息，询问补充。'}

回答使用中文，保持简洁，不超过100字。`;

    const streamClient = new LLMClient(config, customHeaders);

    // 如果有操作反馈，追加到用户消息
    const userMessage = actionFeedback
      ? `${message}${actionFeedback}`
      : message;

    const messages = [
      { role: 'system' as const, content: chatPrompt },
      ...conversation_history.slice(-10).map((msg: { role: string; content: string }) => ({
        role: msg.role as 'user' | 'assistant',
        content: msg.content,
      })),
      { role: 'user' as const, content: userMessage },
    ];

    const stream = streamClient.stream(messages, {
      model: 'doubao-seed-2-0-lite-260215',
    });

    const encoder = new TextEncoder();
    const readableStream = new ReadableStream({
      async start(controller) {
        try {
          // 先发送action信息
          if (actionResult.action) {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ action: actionResult.action, actionParams: actionResult.params })}\n\n`));
          }
          for await (const chunk of stream) {
            if (chunk.content) {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify({ content: chunk.content })}\n\n`));
            }
          }
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ done: true })}\n\n`));
          controller.close();
        } catch (streamErr) {
          const errMsg = streamErr instanceof Error ? streamErr.message : '流式输出错误';
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: errMsg })}\n\n`));
          controller.close();
        }
      },
    });

    return new Response(readableStream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'Transfer-Encoding': 'chunked',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    return new Response(JSON.stringify({ error: 'AI对话失败: ' + message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
