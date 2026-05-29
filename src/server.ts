import { createServer } from 'http';
import { parse } from 'url';
import next from 'next';

const dev = process.env.COZE_PROJECT_ENV !== 'PROD';
const hostname = process.env.HOSTNAME || 'localhost';
const port = parseInt(process.env.PORT || '5000', 10);

// Create Next.js app
const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

// 服务端定时推送检查：每60秒调用一次 /api/push/send-alarm
function startPushAlarmChecker() {
  const CHECK_INTERVAL = 60 * 1000; // 60秒

  const checkAndSend = async () => {
    try {
      const response = await fetch(`http://localhost:${port}/api/push/send-alarm`);
      const data = await response.json();
      if (data.sent > 0) {
        console.log(`[PushAlarm] 已发送 ${data.sent} 条推送通知`);
      } else {
        console.log(`[PushAlarm] 检查完毕: ${data.message || '无到期闹铃'}`);
      }
    } catch (err) {
      console.error('[PushAlarm] 定时检查失败:', err);
    }
  };

  // 启动后延迟30秒开始第一次检查（等数据库连接就绪）
  setTimeout(() => {
    checkAndSend();
    // 之后每60秒检查一次
    setInterval(checkAndSend, CHECK_INTERVAL);
  }, 30_000);

  console.log(`[PushAlarm] 定时推送检查已启动，间隔 ${CHECK_INTERVAL / 1000} 秒`);
}

// 服务端定时DDL清理：每6小时调用一次 /api/ddl/cleanup
function startDDLAutoCleanup() {
  const CLEANUP_INTERVAL = 6 * 60 * 60 * 1000; // 6小时

  const cleanup = async () => {
    try {
      const response = await fetch(`http://localhost:${port}/api/ddl/cleanup`, {
        method: 'POST',
        headers: { 'x-cleanup-token': process.env.CLEANUP_TOKEN || 'ddl-cleanup-internal-2025' },
      });
      const data = await response.json();
      if (data.deleted > 0) {
        console.log(`[DDLCleanup] 已清理 ${data.deleted} 条过期/已完成DDL`);
      } else {
        console.log(`[DDLCleanup] 检查完毕: ${data.message || '无需清理'}`);
      }
    } catch (err) {
      console.error('[DDLCleanup] 定时清理失败:', err);
    }
  };

  // 启动后延迟60秒开始第一次清理
  setTimeout(() => {
    cleanup();
    setInterval(cleanup, CLEANUP_INTERVAL);
  }, 60_000);

  console.log(`[DDLCleanup] 定时清理已启动，间隔 ${CLEANUP_INTERVAL / 1000 / 3600} 小时`);
}

app.prepare().then(() => {
  const server = createServer(async (req, res) => {
    try {
      const parsedUrl = parse(req.url!, true);
      await handle(req, res, parsedUrl);
    } catch (err) {
      console.error('Error occurred handling', req.url, err);
      res.statusCode = 500;
      res.end('Internal server error');
    }
  });
  server.once('error', err => {
    console.error(err);
    process.exit(1);
  });
  server.listen(port, () => {
    console.log(
      `> Server listening at http://${hostname}:${port} as ${
        dev ? 'development' : process.env.COZE_PROJECT_ENV
      }`,
    );
    // 启动推送闹铃定时检查
    startPushAlarmChecker();
    // 启动DDL自动清理
    startDDLAutoCleanup();
  });
});
