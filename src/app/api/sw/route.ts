import { NextRequest, NextResponse } from 'next/server';

// Service Worker API Route - 通过API提供SW文件内容
// 避免public目录下的SW文件被CDN/代理清空导致Content-Length:0
export async function GET(request: NextRequest) {
  // 从请求中获取域名，用于构建API URL
  const host = request.headers.get('host') || '';
  const protocol = request.headers.get('x-forwarded-proto') || 'https';

  const swCode = `
const SW_VERSION = 'v5-periodic-sync';
const CACHE_NAME = 'ddl-pwa-v5';
const PRECACHE_URLS = ['/', '/manifest.json', '/icon-192.png', '/icon-512.png'];
const API_BASE = '${protocol}://${host}';

// ==================== Install & Activate ====================
self.addEventListener('install', (event) => {
  console.log('[SW] install', SW_VERSION);
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(PRECACHE_URLS).catch((err) => {
        console.warn('[SW] precache failed (OK for first install):', err);
      });
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  console.log('[SW] activate', SW_VERSION);
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
    ).then(() => self.clients.claim()).then(() => startAlarmPolling()))
  );
});

// ==================== Fetch (Network First + Cache Fallback) ====================
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // 每次fetch唤醒SW时顺便检查闹铃
  checkAlarmsOnWake();
  if (url.pathname.startsWith('/api/')) return;
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request).then((response) => {
      if (response.ok) {
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
      }
      return response;
    }).catch(() => {
      return caches.match(event.request).then((cached) => {
        return cached || new Response('Offline', { status: 503 });
      });
    })
  );
});

// ==================== Push (接收服务端推送) ====================
self.addEventListener('push', (event) => {
  checkAlarmsOnWake(); // push唤醒时也检查闹铃
  let data = { title: 'DDL提醒', body: '你有一个DDL即将到期！', icon: '/icon-192.png', tag: 'ddl-alarm' };
  if (event.data) {
    try { data = { ...data, ...event.data.json() }; } catch (e) { data.body = event.data.text() || data.body; }
  }
  const options = {
    body: data.body, icon: data.icon || '/icon-192.png', badge: '/icon-192.png',
    tag: data.tag || 'ddl-alarm', vibrate: [200,100,200,100,200],
    requireInteraction: true, renotify: true,
    data: { url: data.url || '/', ddlId: data.ddlId || null },
    actions: [{ action: 'view', title: '查看详情' }, { action: 'dismiss', title: '知道了' }],
  };
  event.waitUntil(self.registration.showNotification(data.title, options));
});

// ==================== Notification Click ====================
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'dismiss') return;
  const ddlId = event.notification.data?.ddlId || null;
  const alarmMsg = event.notification.data?.alarmMsg || null;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.includes(self.location.origin) && 'focus' in client) {
          client.postMessage({ type: 'ALARM_FROM_PUSH', ddlId: ddlId, alarmMsg: alarmMsg });
          return client.focus();
        }
      }
      let openUrl = '/';
      if (ddlId) openUrl += '?alarm_ddl=' + encodeURIComponent(ddlId);
      if (alarmMsg) openUrl += (ddlId ? '&' : '?') + 'alarm_msg=' + encodeURIComponent(alarmMsg);
      return self.clients.openWindow(openUrl);
    })
  );
});

// ==================== SW 闹铃轮询（核心功能） ====================
let alarmPollingTimer = null;
let knownAlarmIds = new Set(); // 已通知过的alarm ID，避免重复通知
let lastAlarmCheck = 0; // 上次检查时间戳，防止过于频繁

function startAlarmPolling() {
  if (alarmPollingTimer) return;
  console.log('[SW/Alarm] 启动闹铃轮询，间隔30秒');
  checkAlarmsFromSW(); // 立即检查一次
  alarmPollingTimer = setInterval(checkAlarmsFromSW, 30000); // 每30秒检查
}

// SW被唤醒时立即检查闹铃（不管什么事件唤醒的）
function checkAlarmsOnWake() {
  const now = Date.now();
  // 至少间隔10秒，避免频繁检查
  if (now - lastAlarmCheck < 10000) return;
  checkAlarmsFromSW();
}

async function checkAlarmsFromSW() {
  lastAlarmCheck = Date.now();
  try {
    // 从所有打开的client中获取userId
    const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    
    // 从client获取已登录用户的ID
    const userIds = new Set();
    for (const client of clientList) {
      // 通过postMessage请求client提供userId
      // 但SW不能同步等待回复，所以用另一种方式：直接调API查所有到期alarm
    }
    
    // 直接查API：获取所有到期闹铃（不需要userId，服务端会返回该查的）
    const response = await fetch(API_BASE + '/api/alarm?sw_check=true');
    if (!response.ok) return;
    
    const data = await response.json();
    const alarms = data.alarms || [];
    
    if (alarms.length === 0) return;
    
    // 过滤已通知过的
    const newAlarms = alarms.filter(a => !knownAlarmIds.has(a.id));
    if (newAlarms.length === 0) return;
    
    console.log('[SW/Alarm] 发现新闹铃:', newAlarms.length);
    
    for (const alarm of newAlarms) {
      knownAlarmIds.add(alarm.id);
      
      // 限制已知ID集合大小
      if (knownAlarmIds.size > 200) {
        const arr = Array.from(knownAlarmIds);
        knownAlarmIds = new Set(arr.slice(-100));
      }
      
      const ddlTitle = alarm.ddls?.title || alarm.ddl_title || 'DDL';
      const options = {
        body: alarm.message || '「' + ddlTitle + '」即将到期！',
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: 'ddl-alarm-' + alarm.ddl_id,
        vibrate: [200,100,200,100,200],
        requireInteraction: true,
        renotify: true,
        data: { 
          url: '/', 
          ddlId: alarm.ddl_id || null,
          alarmMsg: alarm.message || null
        },
        actions: [
          { action: 'view', title: '查看详情' },
          { action: 'dismiss', title: '知道了' }
        ],
      };
      
      await self.registration.showNotification('DDL提醒', options);
    }
    
    // 通知前端刷新闹铃状态
    for (const client of clientList) {
      client.postMessage({ type: 'ALARM_FROM_SW', count: newAlarms.length });
    }
    
  } catch (err) {
    console.error('[SW/Alarm] 检查失败:', err);
  }
}

// 前端消息处理
self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data) return;
  
  if (data.type === 'START_ALARM_POLLING') {
    console.log('[SW] 收到启动闹铃轮询请求');
    startAlarmPolling();
  }
  
  if (data.type === 'STOP_ALARM_POLLING') {
    console.log('[SW] 收到停止闹铃轮询请求');
    if (alarmPollingTimer) {
      clearInterval(alarmPollingTimer);
      alarmPollingTimer = null;
    }
  }
  
  if (data.type === 'CHECK_ALARMS_NOW') {
    console.log('[SW] 收到立即检查闹铃请求');
    checkAlarmsFromSW();
  }
  
  if (data.type === 'CLEAR_KNOWN_ALARMS') {
    knownAlarmIds.clear();
  }
  
  if (data.type === 'PUSH_SUBSCRIPTION_CHANGED') {
    // 前端会处理重新保存
  }
  
  // 前端请求注册Periodic Background Sync
  if (data.type === 'REGISTER_PERIODIC_SYNC') {
    console.log('[SW] 收到注册Periodic Background Sync请求');
    self.registration.periodicSync.register('ddl-alarm-check', {
      minInterval: 12 * 60 * 60 * 1000, // 最少12小时检查一次（浏览器控制实际频率）
    }).then(() => {
      console.log('[SW/PeriodicSync] 注册成功');
    }).catch((err) => {
      console.warn('[SW/PeriodicSync] 注册失败（可能浏览器不支持或未安装PWA）:', err);
    });
  }
  
  // 前端请求检查错过的闹铃（浏览器关闭期间漏掉的）
  if (data.type === 'CHECK_MISSED_ALARMS') {
    console.log('[SW] 收到检查错过闹铃请求');
    checkAlarmsFromSW();
  }
});

// ==================== Periodic Background Sync ====================
// 已安装的PWA可以利用此事件在浏览器后台定期唤醒SW检查闹铃
self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'ddl-alarm-check') {
    console.log('[SW/PeriodicSync] 触发定期闹铃检查');
    event.waitUntil(checkAlarmsFromSW());
  }
});

// ==================== Push subscription change ====================
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    self.registration.pushManager.subscribe({ userVisibleOnly: true })
    .then((subscription) => self.clients.matchAll({ type: 'window' }).then((clients) => {
      for (const client of clients) client.postMessage({ type: 'PUSH_SUBSCRIPTION_CHANGED', subscription: subscription.toJSON() });
    })).catch((err) => console.error('[SW] resubscribe failed:', err))
  );
});
`;

  return new NextResponse(swCode, {
    status: 200,
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Service-Worker-Allowed': '/',
    },
  });
}
