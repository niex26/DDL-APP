'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';

// DDL App - v2.1 alarm fix (activeAlarmRef pattern)
// 强制刷新：如果浏览器缓存了旧代码导致未定义变量错误，自动刷新清除缓存
if (typeof window !== 'undefined') {
  window.addEventListener('error', (e) => {
    if (e.message && e.message.includes('is not defined') && !sessionStorage.getItem('ddl_force_refreshed')) {
      sessionStorage.setItem('ddl_force_refreshed', '1');
      window.location.reload();
    }
  });
}

// ==================== TYPES ====================
interface User {
  id: string;
  name: string;
  email: string;
  role: 'student' | 'teacher';
  teacher_code?: string;
  default_reminder_days?: number;
  default_reminder_hours?: number;
}

interface DDL {
  id: string;
  title: string;
  description?: string;
  course_name?: string;
  deadline: string;
  created_by: string;
  is_public: boolean;
  priority: string;
  attachment_urls?: string[];
  reminder_days_before?: number;
  reminder_hours_before?: number;
  reminder_times?: { months: number; weeks: number; days: number; hours: number }[];
  created_at: string;
  updated_at?: string;
  users?: { name: string; role: string; avatar_url?: string };
  classes?: { id: string; name: string } | null;
  subscription?: { is_completed: boolean; reminder_days_before: number; reminder_hours_before: number };
  is_private?: boolean;
  is_completed?: boolean;
  rating_info?: { avg: number; count: number; distribution?: Record<string, number> };
  comment_count?: number;
}

interface Comment {
  id: string;
  ddl_id: string;
  user_id: string;
  content: string;
  parent_id?: string | null;
  created_at: string;
  users?: { name: string; role: string; avatar_url?: string };
  reply_to_user?: { name: string } | null;
}

interface RatingData {
  avg: number;
  count: number;
  distribution: Record<string, number>;
  my_rating: number | null;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  action?: string | null;
  actionSuccess?: boolean;
}

interface ClassItem {
  id: string;
  name: string;
  invite_code: string;
  teacher_id?: string;
  member_count?: number;
  created_at: string;
  joined_at?: string;
  users?: { name: string; teacher_code?: string; avatar_url?: string };
}

interface Notification {
  id: string;
  ddl_id: string;
  type: string;
  message: string;
  is_read: boolean;
  trigger_at?: string;
  created_at: string;
  ddls?: { title: string; deadline: string; course_name?: string };
}

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

type TabType = 'public' | 'my' | 'ai' | 'settings';
type ReminderTime = { months: number; weeks: number; days: number; hours: number };

// ==================== ICONS (inline SVG) ====================
const Icons = {
  PublicDDL: () => (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" /><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
    </svg>
  ),
  MyDDL: () => (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  ),
  AI: () => (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2a4 4 0 0 0-4 4v2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2h-2V6a4 4 0 0 0-4-4z" /><circle cx="9" cy="15" r="1" /><circle cx="15" cy="15" r="1" />
    </svg>
  ),
  Settings: () => (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" /><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
    </svg>
  ),
  Bell: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  ),
  Search: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" />
    </svg>
  ),
  Plus: () => (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 5v14M5 12h14" />
    </svg>
  ),
  Back: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M19 12H5M12 19l-7-7 7-7" />
    </svg>
  ),
  Send: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" />
    </svg>
  ),
  Star: ({ filled = false }: { filled?: boolean }) => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  ),
  Trash: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </svg>
  ),
  Clock: () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
    </svg>
  ),
  Alarm: () => (
    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="13" r="8" /><path d="M12 9v4l2 2" /><path d="M5 3L2 6" /><path d="M22 6l-3-3" />
    </svg>
  ),
  Close: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 6L6 18M6 6l12 12" />
    </svg>
  ),
  Filter: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
    </svg>
  ),
  Edit: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
    </svg>
  ),
  Reply: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="9 17 4 12 9 7" /><path d="M20 18v-2a4 4 0 0 0-4-4H4" />
    </svg>
  ),
  Check: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  ),
  File: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><polyline points="13 2 13 9 20 9" />
    </svg>
  ),
  Lock: () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  ),
  Users: () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  ),
};

// ==================== HELPERS ====================
function formatReminderTime(dateStr: string): string {
  const d = new Date(dateStr);
  const now = new Date();
  const diff = d.getTime() - now.getTime();
  const month = d.getMonth() + 1;
  const day = d.getDate();
  const hours = d.getHours().toString().padStart(2, '0');
  const minutes = d.getMinutes().toString().padStart(2, '0');
  const datePart = `${month}/${day} ${hours}:${minutes}`;
  if (diff <= 0) return datePart;
  const diffDays = Math.floor(diff / 86400000);
  const diffHours = Math.floor((diff % 86400000) / 3600000);
  if (diffDays > 0) return `${datePart}（${diffDays}天后）`;
  if (diffHours > 0) return `${datePart}（${diffHours}小时后）`;
  return `${datePart}（即将）`;
}

function timeAgo(dateStr: string): string {
  const now = new Date();
  const date = new Date(dateStr);
  const diff = now.getTime() - date.getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes}分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}天前`;
  return `${Math.floor(days / 30)}月前`;
}

function formatDeadline(deadline: string): string {
  const d = new Date(deadline);
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
}

function getCountdown(deadline: string): { text: string; urgent: boolean } {
  const now = new Date();
  const dl = new Date(deadline);
  const diff = dl.getTime() - now.getTime();
  if (diff <= 0) return { text: '已结束', urgent: true };
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  if (days > 0) return { text: `${days}天${hours}时`, urgent: days <= 1 };
  if (hours > 0) return { text: `${hours}时${mins}分`, urgent: true };
  return { text: `${mins}分钟`, urgent: true };
}

function getDDLCountdown(deadline: string, title?: string): string {
  const now = new Date();
  const dl = new Date(deadline);
  const diff = dl.getTime() - now.getTime();
  const name = title ? `「${title.length > 8 ? title.slice(0, 8) + '...' : title}」` : 'DDL';
  if (diff <= 0) {
    const overDays = Math.floor(Math.abs(diff) / 86400000);
    const overHours = Math.floor((Math.abs(diff) % 86400000) / 3600000);
    if (overDays > 0) return `${name}已过期${overDays}天`;
    if (overHours > 0) return `${name}已过期${overHours}小时`;
    return `${name}已过期`;
  }
  const diffDays = Math.floor(diff / 86400000);
  const diffHours = Math.floor((diff % 86400000) / 3600000);
  if (diffDays > 0) return `距离${name}还有${diffDays}天`;
  if (diffHours > 0) return `距离${name}还有${diffHours}小时`;
  return `${name}即将到期`;
}

function isExpired(deadline: string): boolean {
  return new Date(deadline) < new Date();
}

/** 根据截止时间和提醒配置计算具体提醒日期 */
function calcReminderDates(deadline: string, reminderTimes?: { months: number; weeks: number; days: number; hours: number }[]): { date: Date; label: string; past: boolean }[] {
  const dl = new Date(deadline);
  const now = new Date();
  const times = reminderTimes && reminderTimes.length > 0 ? reminderTimes : [{ months: 0, weeks: 0, days: 1, hours: 0 }];
  return times.map(rt => {
    const totalMs = ((rt.months * 30 + rt.weeks * 7 + rt.days) * 24 * 60 * 60 + rt.hours * 60 * 60) * 1000;
    const date = new Date(dl.getTime() - totalMs);
    const past = date <= now;
    const parts: string[] = [];
    if (rt.months > 0) parts.push(`${rt.months}个月`);
    if (rt.weeks > 0) parts.push(`${rt.weeks}周`);
    if (rt.days > 0) parts.push(`${rt.days}天`);
    if (rt.hours > 0) parts.push(`${rt.hours}小时`);
    const label = parts.length > 0 ? `提前${parts.join('')}` : '截止时';
    return { date, label, past };
  });
}

function calcReminderTotalMs(rt: { months: number; weeks: number; days: number; hours: number }): number {
  return ((rt.months * 30 + rt.weeks * 7 + rt.days) * 24 * 60 * 60 + rt.hours * 60 * 60) * 1000;
}
function isReminderValid(deadline: string, rt: { months: number; weeks: number; days: number; hours: number }): boolean {
  if (!deadline) return true;
  const reminderTime = new Date(new Date(deadline).getTime() - calcReminderTotalMs(rt));
  return reminderTime.getTime() > Date.now() + 60 * 1000;
}
function allRemindersValid(deadline: string, reminderTimes: Array<{ months: number; weeks: number; days: number; hours: number }>): boolean {
  if (!deadline) return true;
  if (!reminderTimes || reminderTimes.length === 0) return false;
  for (const rt of reminderTimes) {
    if (!isReminderValid(deadline, rt)) return false;
  }
  // 检查提醒时间之间至少间隔1分钟
  const deadlineDate = new Date(deadline).getTime();
  const triggerMs = reminderTimes.map(rt => {
    const totalMs = (rt.months || 0) * 30 * 24 * 3600_000 + (rt.weeks || 0) * 7 * 24 * 3600_000 + (rt.days || 0) * 24 * 3600_000 + (rt.hours || 0) * 3600_000;
    return deadlineDate - totalMs;
  }).sort((a, b) => a - b);
  for (let i = 1; i < triggerMs.length; i++) {
    if (triggerMs[i] - triggerMs[i - 1] < 60_000) return false; // 间隔不足1分钟
  }
  return true;
}
function deadlineForLocalInput(d: string | undefined): string {
  if (!d) return '';
  try {
    const date = new Date(d);
    const pad = (n: number) => n.toString().padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  } catch { return ''; }
}

function getMinDeadline(): string {
  // 截止时间至少为当前时间 + 1分钟
  const d = new Date(Date.now() + 60 * 1000);
  // datetime-local 格式: YYYY-MM-DDTHH:mm
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function isDeadlineValid(deadline: string): boolean {
  if (!deadline) return false;
  const d = new Date(deadline);
  const min = new Date(Date.now() + 60 * 1000);
  return d > min;
}

function getPriorityTag(priority: string): { label: string; className: string } {
  switch (priority) {
    case 'urgent': return { label: '紧急', className: 'tag-urgent' };
    case 'high': return { label: '重要', className: 'tag-high' };
    case 'low': return { label: '低优', className: 'tag-low' };
    default: return { label: '普通', className: 'tag-normal' };
  }
}

function renderStars(score: number, size: number = 14): React.ReactNode {
  return (
    <span style={{ display: 'inline-flex', gap: '1px', color: '#F59E0B' }}>
      {[1, 2, 3, 4, 5].map(i => (
        <svg key={i} width={size} height={size} viewBox="0 0 24 24"
          fill={i <= Math.round(score) ? 'currentColor' : 'none'}
          stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
        </svg>
      ))}
    </span>
  );
}

// ==================== MAIN APP ====================
export default function DDLApp() {
  // Auth state
  const [user, setUser] = useState<User | null>(null);
  const [isRegister, setIsRegister] = useState(false);
  const [isForgotPassword, setIsForgotPassword] = useState(false);
  const [resetSuccess, setResetSuccess] = useState(false);
  const [verifyCodeSent, setVerifyCodeSent] = useState(false);
  const [devVerifyCode, setDevVerifyCode] = useState('');
  const [verifyCode, setVerifyCode] = useState('');
  const [codeCooldown, setCodeCooldown] = useState<Record<string, number>>({});
  const [loginForm, setLoginForm] = useState({ email: '', password: '', name: '', role: 'student' as 'student' | 'teacher', newPassword: '', verify_code: '', teacher_code: '' });
  const [authError, setAuthError] = useState('');
  const [loginRole, setLoginRole] = useState<'student' | 'teacher'>('student');
  const [registeredTeacherCode, setRegisteredTeacherCode] = useState('');
  const [rememberMe, setRememberMe] = useState(true);

  // Tab state
  const [activeTab, setActiveTab] = useState<TabType>('public');

  // DDL states
  const [publicDdls, setPublicDdls] = useState<DDL[]>([]);
  const [myDdls, setMyDdls] = useState<DDL[]>([]);
  const [publicSort, setPublicSort] = useState<'newest' | 'deadline' | 'priority'>('newest');
  const [mySort, setMySort] = useState<'newest' | 'deadline' | 'priority'>('deadline');
  const [searchQuery, setSearchQuery] = useState('');
  const [showPublicSortMenu, setShowPublicSortMenu] = useState(false);
  const [showMySortMenu, setShowMySortMenu] = useState(false);

  // Detail view
  const [selectedDdl, setSelectedDdl] = useState<DDL | null>(null);
  const [detailView, setDetailView] = useState<'none' | 'detail' | 'comments' | 'rating'>('none');

  // Comments
  const [comments, setComments] = useState<Comment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [replyTo, setReplyTo] = useState<{ id: string; name: string } | null>(null);

  // Rating
  const [ratingData, setRatingData] = useState<RatingData | null>(null);
  const [myScore, setMyScore] = useState(3.0);

  // AI Chat - 按 user_id 隔离存储
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const chatMessagesRef = useRef<ChatMessage[]>([]);

  // 保存对话历史到 localStorage（按 user_id）
  const saveChatHistory = useCallback((userId: string, messages: ChatMessage[]) => {
    try {
      localStorage.setItem(`ddl_chat_${userId}`, JSON.stringify(messages));
    } catch { /* ignore quota errors */ }
  }, []);

  // 加载对话历史从 localStorage（按 user_id）
  const loadChatHistory = useCallback((userId: string): ChatMessage[] => {
    try {
      const saved = localStorage.getItem(`ddl_chat_${userId}`);
      if (saved) return JSON.parse(saved);
    } catch { /* ignore parse errors */ }
    return [];
  }, []);

  // Notifications
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [upcomingAlarms, setUpcomingAlarms] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotifications, setShowNotifications] = useState(false);

  // Alarm - 使用ref避免闭包陷阱
  const [activeAlarm, setActiveAlarm] = useState<Notification | null>(null);
  const activeAlarmRef = useRef<Notification | null>(null); // 镜像activeAlarm，避免checkAlarms依赖它
  const dismissedAlarmsRef = useRef(new Set<string>());
  const alarmShowCountRef = useRef(new Map<string, number>());
  const [alarmShowCount, setAlarmShowCount] = useState(0); // 渲染用的展示次数
  const lastAlarmShowTimeRef = useRef(0); // 上次弹窗出现的时间
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showInstallBanner, setShowInstallBanner] = useState(false);
  const [canInstall, setCanInstall] = useState(false); // 是否支持PWA安装
  const [showInstallDialog, setShowInstallDialog] = useState(false);
  const [showPushGuide, setShowPushGuide] = useState(false);
  const alarmAutoHideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const checkAlarmsRef = useRef<() => Promise<void>>(() => Promise.resolve()); // 最新checkAlarms引用
  const MAX_ALARM_SHOWS = 3;
  const ALARM_SHOW_DURATION = 8000; // 每次显示8秒后自动消失
  const alarmAudioRef = useRef<HTMLAudioElement | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const bannerTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Web Push Notification - 注册Service Worker并订阅推送
  const pushSubscriptionRef = useRef<PushSubscription | null>(null);
  const pushRegisteredRef = useRef(false); // 防止重复注册
  const [pushStatus, setPushStatus] = useState<'unsupported' | 'default' | 'granted' | 'denied'>('default');
  const lastOnlineTimeRef = useRef<string>(new Date().toISOString()); // 记录上次在线时间，用于检测错过的闹铃
  const [missedAlarms, setMissedAlarms] = useState<Notification[]>([]); // 错过的闹铃

  // 将VAPID公钥字符串转为Uint8Array（Push API要求）
  const urlBase64ToUint8Array = (base64String: string): Uint8Array => {
    const padding = '='.repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  };

  // 检测推送通知支持状态
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      setPushStatus('unsupported');
      return;
    }
    // 检查当前权限状态
    if ('Notification' in window) {
      setPushStatus(Notification.permission as 'default' | 'granted' | 'denied');
    }
  }, []);

  // PWA安装提示 - 提前注册Service Worker以触发beforeinstallprompt
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    if (isStandalone) return; // 已经是App模式，不显示安装提示

    // 提前注册Service Worker，beforeinstallprompt需要SW已激活才能触发
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/api/sw', { scope: '/' }).then(reg => {
        console.log('[PWA] SW注册成功');
        // 等待SW激活后再触发beforeinstallprompt检查
        const waitActive = () => {
          if (reg.active) {
            console.log('[PWA] SW已激活，等待beforeinstallprompt事件');
            return;
          }
          if (reg.installing) {
            reg.installing.addEventListener('statechange', () => {
              if (reg.active) {
                console.log('[PWA] SW已激活，等待beforeinstallprompt事件');
              }
            });
          }
        };
        waitActive();
      }).catch((err: unknown) => {
        console.warn('[PWA] SW注册失败:', err);
      });
    }

    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
      setCanInstall(true);
      setShowInstallBanner(true);
    };
    window.addEventListener('beforeinstallprompt', handler);
    // 即使没有 beforeinstallprompt 事件，也始终显示安装引导
    // 非 Chrome 环境（如企业微信）需要手动添加到桌面
    setShowInstallBanner(true);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  // 登录后自动弹出推送引导（只弹一次）
  useEffect(() => {
    if (!user || typeof window === 'undefined') return;
    const pushed = localStorage.getItem('pushGuideShown');
    if (pushed) return;
    // 延迟2秒，等页面完全加载
    const timer = setTimeout(() => {
      const perm = Notification.permission;
      if (perm === 'default') {
        setShowPushGuide(true);
      }
      localStorage.setItem('pushGuideShown', '1');
    }, 2000);
    return () => clearTimeout(timer);
  }, [user]);

  const handleInstallApp = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    if (outcome === 'accepted') {
      setShowInstallBanner(false);
    }
    setInstallPrompt(null);
  };

  // 用户主动开启推送通知（必须由用户点击触发，否则浏览器会静默拒绝）
  const enablePushNotification = useCallback(async () => {
    if (!user || typeof window === 'undefined') {
      alert('请先登录后再开启通知');
      return;
    }

    // 检查基本支持
    if (!('Notification' in window)) {
      alert('当前浏览器不支持通知功能。\n请使用 Chrome / Edge 等浏览器访问。');
      setPushStatus('unsupported');
      return;
    }

    try {
      // 1. 请求通知权限（必须在用户交互中调用）
      console.log('[Notify] 请求通知权限...');
      const permission = await Notification.requestPermission();
      console.log('[Notify] 权限结果:', permission);
      setPushStatus(permission as 'default' | 'granted' | 'denied');

      if (permission !== 'granted') {
        alert('通知权限未被允许（当前: ' + permission + '）。\n\n请点击地址栏左侧的锁图标 → 通知 → 改为"允许"，然后刷新页面。');
        return;
      }

      // 2. 注册Service Worker（用于后台通知）
      if ('serviceWorker' in navigator) {
        try {
          const registration = await navigator.serviceWorker.register('/api/sw', { scope: '/' });
          console.log('[Notify] SW注册成功');
          // 等待激活
          if (registration.installing) {
            await new Promise<void>((resolve) => {
              const sw = registration.installing!;
              sw.addEventListener('statechange', () => {
                if (sw.state === 'activated' || sw.state === 'redundant') resolve();
              });
            });
          }
        } catch (swErr) {
          console.warn('[Notify] SW注册失败，降级到普通通知:', swErr);
        }
      }

      // 3. 尝试推送订阅（可选，失败不影响基本通知功能）
      if ('serviceWorker' in navigator && 'PushManager' in window) {
        try {
          const registration = await navigator.serviceWorker.ready;
          const keyRes = await fetch('/api/push/subscribe');
          const { vapidPublicKey } = await keyRes.json();
          if (vapidPublicKey) {
            const applicationServerKey = urlBase64ToUint8Array(vapidPublicKey);
            const subscription = await registration.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: applicationServerKey as unknown as BufferSource,
            });
            pushSubscriptionRef.current = subscription;
            // 保存到服务器
            const saveRes = await fetch('/api/push/subscribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ user_id: user.id, subscription: subscription.toJSON() }),
            });
            const saveData = await saveRes.json();
            if (saveData.success) {
              pushRegisteredRef.current = true;
              console.log('[Notify] 推送订阅保存成功');
            } else {
              console.warn('[Notify] 推送订阅保存失败:', saveData.error);
            }
          }
        } catch (pushErr) {
          console.warn('[Notify] Push API不可用（不影响基本通知）:', pushErr instanceof Error ? pushErr.message : String(pushErr));
        }
      }

      // 4. 发送测试通知确认
      try {
        if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
          const reg = await navigator.serviceWorker.ready;
          reg.showNotification('DDL提醒已开启', {
            body: '切换到其他标签页或最小化浏览器后，也能收到到期提醒！',
            icon: '/favicon.ico',
            tag: 'notify-test',
          });
          // 尝试注册Periodic Background Sync（需要已安装PWA）
          if ('periodicSync' in reg) {
            try {
              await (reg as unknown as { periodicSync: { register: (tag: string, options?: { minInterval?: number }) => Promise<void> } }).periodicSync.register('ddl-alarm-check', {
                minInterval: 12 * 60 * 60 * 1000,
              });
              console.log('[Notify] Periodic Background Sync注册成功');
            } catch (psErr) {
              console.warn('[Notify] Periodic Background Sync注册失败:', psErr);
            }
          }
        } else {
          new Notification('DDL提醒已开启', {
            body: '切换到其他标签页或最小化浏览器后，也能收到到期提醒！',
            icon: '/favicon.ico',
            tag: 'notify-test',
          });
        }
      } catch { /* 忽略 */ }

      alert('通知已开启！切换到其他标签页后也能收到DDL提醒。');

    } catch (err) {
      console.error('[Notify] 开启通知失败:', err);
      alert('开启通知失败: ' + (err instanceof Error ? err.message : String(err)));
    }
  }, [user, urlBase64ToUint8Array]);

  // 监听Service Worker消息（订阅变更等）
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    const handler = (event: MessageEvent) => {
      if (event.data?.type === 'PUSH_SUBSCRIPTION_CHANGED' && user) {
        const subscription = event.data.subscription;
        fetch('/api/push/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ user_id: user.id, subscription }),
        }).catch(() => {});
      }
      // 从推送通知点击进入，触发闹铃弹窗
      if (event.data?.type === 'ALARM_FROM_PUSH' && event.data.ddlId) {
        checkAlarmsRef.current?.();
      }
      // SW后台轮询发现闹铃，通知前端
      if (event.data?.type === 'SW_ALARM_FOUND') {
        // 页面在前台时，直接触发闹铃检查
        if (document.visibilityState === 'visible') {
          checkAlarmsRef.current?.();
        }
      }
    };
    navigator.serviceWorker.addEventListener('message', handler);
    return () => navigator.serviceWorker.removeEventListener('message', handler);
  }, [user]);

  // 从推送通知URL参数进入时，检查闹铃
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('alarm_ddl')) {
      // 延迟1秒等数据加载完
      setTimeout(() => { checkAlarmsRef.current?.(); }, 1000);
      // 清除URL参数
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  // Create DDL modal
  const [showCreateDDL, setShowCreateDDL] = useState(false);
  const [createType, setCreateType] = useState<'public' | 'private'>('private');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [ddlForm, setDdlForm] = useState({
    title: '', description: '', course_name: '', deadline: '',
    priority: 'normal', reminder_days_before: 1, reminder_hours_before: 1,
    class_ids: [] as string[],
    reminder_times: [{ months: 0, weeks: 0, days: 1, hours: 0 }] as { months: number; weeks: number; days: number; hours: number }[],
  });

  // Long press
  const longPressTimer = useRef<NodeJS.Timeout | null>(null);
  const [longPressDdl, setLongPressDdl] = useState<DDL | null>(null);

  // Edit private DDL
  const [showEditDDL, setShowEditDDL] = useState(false);
  const [editForm, setEditForm] = useState(ddlForm);

  // Edit public DDL (for teacher)
  const [showEditPublicDDL, setShowEditPublicDDL] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [showDdlDeleteConfirm, setShowDdlDeleteConfirm] = useState(false);
  const [ddlDeleteTarget, setDdlDeleteTarget] = useState<{id: string; title: string} | null>(null);

  // 自定义提醒弹窗
  const [showCustomReminderModal, setShowCustomReminderModal] = useState(false);
  const [customReminderTarget, setCustomReminderTarget] = useState<DDL | null>(null);
  const [customReminderTimes, setCustomReminderTimes] = useState<Array<{ months: number; weeks: number; days: number; hours: number }>>([{ months: 0, weeks: 0, days: 1, hours: 0 }]);

  const [savingSettings, setSavingSettings] = useState(false);

  // Chat ref
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Classes
  const [myClasses, setMyClasses] = useState<ClassItem[]>([]);
  const [searchCode, setSearchCode] = useState('');
  const [searchResult, setSearchResult] = useState<{ teacher: { id: string; name: string; teacher_code: string; avatar_url?: string }; classes: ClassItem[] } | null>(null);
  const [showClassPanel, setShowClassPanel] = useState(false);
  const [createClassName, setCreateClassName] = useState('');
  const [joiningClass, setJoiningClass] = useState<{ id: string; name: string } | null>(null);
  const [joinInviteCode, setJoinInviteCode] = useState('');
  const [joinError, setJoinError] = useState('');

  // ==================== API CALLS ====================
  const api = useMemo(() => ({
    auth: async (action: string, params: Record<string, string | undefined>) => {
      const res = await fetch('/api/auth', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...params }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '操作失败');
      return data;
    },
    fetchPublicDdls: async (sort: string, search?: string) => {
      const params = new URLSearchParams({ user_id: user!.id, role: user!.role, type: 'public', sort });
      if (search) params.set('search', search);
      const res = await fetch(`/api/ddl?${params}`);
      return res.json();
    },
    fetchMyDdls: async (sort: string, search?: string) => {
      const params = new URLSearchParams({ user_id: user!.id, role: user!.role, type: 'my', sort });
      if (search) params.set('search', search);
      const res = await fetch(`/api/ddl?${params}`);
      return res.json();
    },
    fetchDdlDetail: async (id: string) => {
      const res = await fetch(`/api/ddl/${id}`);
      return res.json();
    },
    createDdl: async (data: Record<string, unknown>) => {
      const res = await fetch('/api/ddl', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
      });
      return res.json();
    },
    updateDdl: async (id: string, data: Record<string, unknown>) => {
      const res = await fetch(`/api/ddl/${id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
      });
      return res.json();
    },
    deleteDdl: async (id: string, _isPublic: boolean, userId: string) => {
      const res = await fetch(`/api/ddl/${id}?user_id=${encodeURIComponent(userId)}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user_id: userId }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '删除失败');
      return data;
    },
    updateSubscription: async (ddlId: string, data: Record<string, unknown>) => {
      const res = await fetch(`/api/ddl/${ddlId}/subscribe`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user_id: user!.id, ...data }),
      });
      return res.json();
    },
    subscribe: async (ddlId: string, reminderDays: number, reminderHours: number, reminderTimes?: ReminderTime[]) => {
      const body: Record<string, unknown> = { user_id: user!.id, reminder_days_before: reminderDays, reminder_hours_before: reminderHours };
      if (reminderTimes && reminderTimes.length > 0) body.reminder_times = reminderTimes;
      const res = await fetch(`/api/ddl/${ddlId}/subscribe`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return res.json();
    },
    fetchComments: async (ddlId: string) => {
      const res = await fetch(`/api/comments?ddl_id=${ddlId}`);
      return res.json();
    },
    postComment: async (data: Record<string, unknown>) => {
      const res = await fetch('/api/comments', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
      });
      return res.json();
    },
    fetchRatings: async (ddlId: string) => {
      const res = await fetch(`/api/ratings?ddl_id=${ddlId}&user_id=${user!.id}`);
      return res.json();
    },
    postRating: async (ddlId: string, score: number) => {
      const res = await fetch('/api/ratings', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ddl_id: ddlId, user_id: user!.id, score }),
      });
      return res.json();
    },
    fetchNotifications: async () => {
      const res = await fetch(`/api/notifications?user_id=${user!.id}`);
      return res.json();
    },
    markNotificationsRead: async (id?: string, excludeUpcomingAlarms = false) => {
      const body: Record<string, unknown> = id ? { id } : { mark_all: true, user_id: user!.id, exclude_upcoming_alarms: excludeUpcomingAlarms };
      const res = await fetch('/api/notifications', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return res.json();
    },
    checkAlarms: async () => {
      const res = await fetch(`/api/alarm?user_id=${user!.id}`);
      return res.json();
    },
    dismissAlarm: async (id?: string) => {
      const res = await fetch('/api/alarm', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, user_id: user!.id }),
      });
      return res.json();
    },
    // Classes
    fetchMyClasses: async () => {
      const res = await fetch(`/api/classes?user_id=${user!.id}&role=${user!.role}`);
      return res.json();
    },
    searchTeacher: async (code: string) => {
      const res = await fetch(`/api/classes?search=${code}`);
      return res.json();
    },
    createClass: async (name: string) => {
      const res = await fetch('/api/classes', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create', user_id: user!.id, role: user!.role, name }),
      });
      return res.json();
    },
    joinClass: async (classId: string, inviteCode: string) => {
      const res = await fetch('/api/classes', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'join', user_id: user!.id, class_id: classId, invite_code: inviteCode }),
      });
      return res.json();
    },
    leaveClass: async (classId: string) => {
      const res = await fetch(`/api/classes/${classId}?user_id=${user!.id}&role=${user!.role}`, { method: 'DELETE' });
      return res.json();
    },
  }), [user]);

  // ==================== FETCH FUNCTIONS ====================
  const fetchPublicDdls = async () => {
    if (!user) return;
    const data = await api.fetchPublicDdls(publicSort, searchQuery);
    if (data.ddls) setPublicDdls(data.ddls);
  };

  const fetchMyDdls = async () => {
    if (!user) return;
    const data = await api.fetchMyDdls(mySort, searchQuery);
    if (data.ddls) setMyDdls(data.ddls);
  };

  const fetchUnreadCount = useCallback(async () => {
    if (!user) return;
    try {
      const res = await fetch(`/api/notifications?user_id=${user.id}`);
      const data = await res.json();
      if (data.notifications) {
        setNotifications(data.notifications);
        const newUnread = data.notifications.filter((n: Notification) => !n.is_read).length;
        setUnreadCount(newUnread);
        // 有新未读通知时重置横幅消失状态
        if (newUnread > 0) {
          setBannerDismissed(false);
          if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
          bannerTimerRef.current = setTimeout(() => setBannerDismissed(true), 8000);
        }
      }
      if (data.upcoming_alarms) {
        setUpcomingAlarms(data.upcoming_alarms);
      }
    } catch (err) {
      console.error('fetchUnreadCount error:', err);
    }
  }, [user]);

  const fetchMyClasses = async () => {
    if (!user) return;
    const data = await api.fetchMyClasses();
    if (data.classes) setMyClasses(data.classes);
  };

  const showAlarmWithAutoHide = useCallback((alarm: Notification) => {
    setActiveAlarm(alarm);
    activeAlarmRef.current = alarm; // 同步ref
    // 发送浏览器通知（页面在后台/最小化时也能看到）
    const ddl = alarm.ddls as { title?: string; deadline?: string } | null;
    const notifBody = alarm.message || `「${ddl?.title || '未命名'}」即将到期！`;
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      try {
        // 优先使用Service Worker的showNotification（后台标签页也能弹出）
        if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
          navigator.serviceWorker.ready.then(reg => {
            reg.showNotification('DDL提醒', {
              body: notifBody,
              icon: '/favicon.ico',
              tag: `ddl-alarm-${alarm.ddl_id}`,
              requireInteraction: true,
              data: { url: window.location.href }
            });
          }).catch(() => {
            // SW方式失败，降级到普通Notification
            new Notification('DDL提醒', {
              body: notifBody,
              icon: '/favicon.ico',
              tag: `ddl-alarm-${alarm.ddl_id}`,
              requireInteraction: true,
            });
          });
        } else {
          new Notification('DDL提醒', {
            body: notifBody,
            icon: '/favicon.ico',
            tag: `ddl-alarm-${alarm.ddl_id}`,
            requireInteraction: true,
          });
        }
      } catch { /* 忽略通知API错误 */ }
    }
    // 记录显示次数
    const count = (alarmShowCountRef.current.get(alarm.id) || 0) + 1;
    alarmShowCountRef.current.set(alarm.id, count);
    setAlarmShowCount(count);
    // 8秒后自动消失，然后等5秒再检查下一个闹铃（避免连续弹出）
    if (alarmAutoHideTimer.current) clearTimeout(alarmAutoHideTimer.current);
    alarmAutoHideTimer.current = setTimeout(() => {
      setActiveAlarm(null);
      setAlarmShowCount(0);
      activeAlarmRef.current = null; // 同步ref
      lastAlarmShowTimeRef.current = Date.now(); // 记录弹窗消失时间
      // 如果已达3次，标记为已dismiss不再重复弹窗，但不标记已读（让铃铛保持提示）
      if (count >= MAX_ALARM_SHOWS) {
        dismissedAlarmsRef.current.add(alarm.id);
      }
      // 5秒后再检查下一个闹铃 — 使用ref获取最新checkAlarms
      setTimeout(() => checkAlarmsRef.current(), 5000);
    }, ALARM_SHOW_DURATION);
  }, []);

  const dismissAlarm = useCallback(async (alarm: Notification) => {
    dismissedAlarmsRef.current.add(alarm.id);
    if (alarmAutoHideTimer.current) clearTimeout(alarmAutoHideTimer.current);
    await api.markNotificationsRead(alarm.id).catch(() => {});
    fetchUnreadCount();
    setActiveAlarm(null);
    setAlarmShowCount(0);
    activeAlarmRef.current = null; // 同步ref
    lastAlarmShowTimeRef.current = Date.now(); // 记录弹窗消失时间
    // dismiss后等5秒再检查下一个闹铃
    setTimeout(() => checkAlarmsRef.current(), 5000);
  }, [api, fetchUnreadCount]);

  const checkAlarms = useCallback(async () => {
    if (!user) return;
    // 用ref检查是否有活跃alarm，避免activeAlarm状态变化导致本函数重建
    if (activeAlarmRef.current) return;
    // 防抖：距离上次弹窗消失不到5秒，不弹新的（避免连续弹出）
    if (Date.now() - lastAlarmShowTimeRef.current < 5000 && lastAlarmShowTimeRef.current > 0) return;
    try {
      const data = await api.checkAlarms();
      if (data.alarms && data.alarms.length > 0) {
        const dismissed = dismissedAlarmsRef.current;
        const showCounts = alarmShowCountRef.current;
        const pending = data.alarms.filter((a: Notification) =>
          !dismissed.has(a.id) && (showCounts.get(a.id) || 0) < MAX_ALARM_SHOWS
        );
        if (pending.length > 0) {
          showAlarmWithAutoHide(pending[0]);
          fetchUnreadCount();
        }
      }
    } catch (err) {
      console.error('[Alarm] checkAlarms失败:', err);
    }
  }, [user, api, showAlarmWithAutoHide, fetchUnreadCount]);

  // ==================== EFFECTS ====================
  // Auto-cleanup completed DDLs older than 3 days
  useEffect(() => {
    if (user) {
      fetch('/api/ddl/cleanup', { method: 'POST' }).catch(() => {});
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  // 检测错过的闹铃（浏览器关闭期间漏掉的DDL提醒）
  useEffect(() => {
    if (!user || typeof window === 'undefined') return;
    
    const checkMissedAlarms = async () => {
      try {
        const lastTime = localStorage.getItem('ddl_last_online_time');
        if (!lastTime) {
          // 首次使用，记录当前时间
          localStorage.setItem('ddl_last_online_time', new Date().toISOString());
          return;
        }
        
        const timeDiff = Date.now() - new Date(lastTime).getTime();
        // 如果离线不到1分钟，不需要检查错过的闹铃
        if (timeDiff < 60 * 1000) return;
        
        const res = await fetch(`/api/alarm?user_id=${user.id}&missed_since=${encodeURIComponent(lastTime)}`);
        const data = await res.json();
        
        if (data.alarms && data.alarms.length > 0) {
          // 过滤掉已dismiss的
          const newMissed = data.alarms.filter((a: Notification) => !dismissedAlarmsRef.current.has(a.id));
          if (newMissed.length > 0) {
            setMissedAlarms(newMissed);
          }
        }
        
        // 更新最后在线时间
        localStorage.setItem('ddl_last_online_time', new Date().toISOString());
      } catch (err) {
        console.error('[MissedAlarms] 检查失败:', err);
      }
    };
    
    checkMissedAlarms();
    
    // 定期更新在线时间（每30秒）
    const interval = setInterval(() => {
      localStorage.setItem('ddl_last_online_time', new Date().toISOString());
    }, 30000);
    
    return () => clearInterval(interval);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  // 注册Periodic Background Sync（已安装PWA后可在浏览器后台定期唤醒SW）
  useEffect(() => {
    if (!user || typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    
    const registerPeriodicSync = async () => {
      try {
        const registration = await navigator.serviceWorker.ready;
        if ('periodicSync' in registration) {
          const status = await navigator.permissions.query({ name: 'periodic-background-sync' as PermissionName });
          if (status.state === 'granted') {
            await (registration as unknown as { periodicSync: { register: (tag: string, options?: { minInterval?: number }) => Promise<void> } }).periodicSync.register('ddl-alarm-check', {
              minInterval: 12 * 60 * 60 * 1000, // 最少12小时
            });
            console.log('[PeriodicSync] 注册成功');
          }
        }
      } catch (err) {
        // Periodic Background Sync不支持或注册失败，不影响核心功能
        console.warn('[PeriodicSync] 注册失败（可能未安装PWA或浏览器不支持）:', err instanceof Error ? err.message : String(err));
      }
    };
    
    // 延迟3秒后尝试注册（等SW完全激活）
    const timer = setTimeout(registerPeriodicSync, 3000);
    return () => clearTimeout(timer);
  }, [user]);

  useEffect(() => {
    if (user) {
      fetchPublicDdls();
      const interval = setInterval(fetchPublicDdls, 10000);
      const handleVisibility = () => { if (document.visibilityState === 'visible') fetchPublicDdls(); };
      document.addEventListener('visibilitychange', handleVisibility);
      return () => { clearInterval(interval); document.removeEventListener('visibilitychange', handleVisibility); };
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, publicSort, searchQuery]);

  useEffect(() => {
    if (user) {
      fetchMyDdls();
      const interval = setInterval(fetchMyDdls, 10000);
      const handleVisibility = () => { if (document.visibilityState === 'visible') fetchMyDdls(); };
      document.addEventListener('visibilitychange', handleVisibility);
      return () => { clearInterval(interval); document.removeEventListener('visibilitychange', handleVisibility); };
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, mySort, searchQuery]);

  useEffect(() => {
    if (user) {
      fetchUnreadCount();
      fetchMyClasses();
      const interval = setInterval(fetchUnreadCount, 30000);
      return () => clearInterval(interval);
    }
  }, [user, fetchUnreadCount]);

  // 同步checkAlarmsRef，让其他闭包（如showAlarmWithAutoHide）总是调用最新版
  useEffect(() => {
    checkAlarmsRef.current = checkAlarms;
  }, [checkAlarms]);

  useEffect(() => {
    if (user) {
      checkAlarms();
      const interval = setInterval(checkAlarms, 15000);
      // 页面从后台恢复时立即检查闹铃
      const handleVisibility = () => {
        if (document.visibilityState === 'visible') {
          checkAlarms();
        }
        // 页面进入后台时，确保通知权限已授予，并通知SW开始后台轮询
        if (document.visibilityState === 'hidden') {
          if ('Notification' in window && Notification.permission === 'default') {
            Notification.requestPermission();
          }
          // 通知SW页面已进入后台，开始轮询闹铃
          if (navigator.serviceWorker?.controller) {
            navigator.serviceWorker.controller.postMessage({
              type: 'PAGE_HIDDEN',
              userId: user?.id
            });
          }
        }
        // 页面恢复前台时，通知SW停止轮询
        if (document.visibilityState === 'visible') {
          if (navigator.serviceWorker?.controller) {
            navigator.serviceWorker.controller.postMessage({
              type: 'PAGE_VISIBLE'
            });
          }
        }
      };
      document.addEventListener('visibilitychange', handleVisibility);
      return () => {
        clearInterval(interval);
        document.removeEventListener('visibilitychange', handleVisibility);
        // 页面关闭时也通知SW开始轮询
        if (navigator.serviceWorker?.controller) {
          navigator.serviceWorker.controller.postMessage({
            type: 'PAGE_HIDDEN',
            userId: user?.id
          });
        }
      };
    }
  }, [user, checkAlarms]);

  // user 变化时切换对话历史
  useEffect(() => {
    if (user?.id) {
      const history = loadChatHistory(user.id);
      setChatMessages(history);
      chatMessagesRef.current = history;
    } else {
      setChatMessages([]);
      chatMessagesRef.current = [];
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // 对话历史变化时持久化
  useEffect(() => {
    if (user?.id && chatMessages.length > 0) {
      saveChatHistory(user.id, chatMessages);
    }
    chatMessagesRef.current = chatMessages;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatMessages]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  // ==================== HANDLERS ====================
  const handleAuth = async () => {
    if (isForgotPassword) {
      if (!loginForm.email || !loginForm.newPassword) return;
      try {
        const res = await fetch('/api/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'reset-password', email: loginForm.email, newPassword: loginForm.newPassword, verify_code: loginForm.verify_code }),
        });
        const data = await res.json();
        if (!res.ok) {
          setAuthError(data.error || '重置失败');
          return;
        }
        setResetSuccess(true);
        setAuthError('');
      } catch {
        setAuthError('网络错误，请重试');
      }
      return;
    }

    if (isRegister) {
      if (!loginForm.name) { setAuthError('请输入姓名'); return; }
      if (!loginForm.email) { setAuthError('请输入邮箱'); return; }
      if (!loginForm.password) { setAuthError('请输入密码'); return; }
      if (!loginForm.verify_code) { setAuthError('请输入邮箱验证码'); return; }
    } else {
      if (!loginForm.email || !loginForm.password) { setAuthError('请输入邮箱和密码'); return; }
      if (loginRole === 'teacher' && !loginForm.teacher_code) { setAuthError('请输入老师ID'); return; }
    }
    try {
      setAuthError('');
      const data = isRegister
        ? await api.auth('register', { name: loginForm.name, email: loginForm.email, password: loginForm.password, role: loginRole, verify_code: loginForm.verify_code })
        : await api.auth('login', { email: loginForm.email, password: loginForm.password, teacher_code: loginRole === 'teacher' ? loginForm.teacher_code : undefined });
      if (data.user) {
        if (isRegister && loginRole === 'teacher' && data.teacher_code) {
          setRegisteredTeacherCode(data.teacher_code);
        } else {
          setUser(data.user);
          const { password: _, ...safeUser } = data.user;
          if (rememberMe) {
            localStorage.setItem('ddl_user', JSON.stringify(safeUser));
            sessionStorage.removeItem('ddl_user');
          } else {
            sessionStorage.setItem('ddl_user', JSON.stringify(safeUser));
            localStorage.removeItem('ddl_user');
          }
        }
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : '操作失败');
    }
  };

  const resetAllState = () => {
    setPublicDdls([]);
    setMyDdls([]);
    setNotifications([]);
    setUnreadCount(0);
    setSelectedDdl(null);
    setChatMessages([]);
    setLoginForm({ email: '', password: '', name: '', role: 'student', newPassword: '', verify_code: '', teacher_code: '' });
    setVerifyCodeSent(false);
    setDevVerifyCode('');
    setLoginRole('student');
    setIsRegister(false);
    setIsForgotPassword(false);
    setResetSuccess(false);
    setAuthError('');
    setRegisteredTeacherCode('');
    setShowDdlDeleteConfirm(false);
    setDdlDeleteTarget(null);
    dismissedAlarmsRef.current = new Set();
    alarmShowCountRef.current = new Map();
    lastAlarmShowTimeRef.current = 0;
    setActiveAlarm(null);
    activeAlarmRef.current = null;
    if (alarmAutoHideTimer.current) clearTimeout(alarmAutoHideTimer.current);
    setBannerDismissed(false);
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    setSearchQuery('');
    setSearchCode('');
    setSearchResult(null);
  };

  const handleDeleteAccount = async () => {
    if (!deletePassword) { alert('请输入密码确认'); return; }
    if (!user?.id) { alert('用户信息异常，请重新登录'); return; }
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete-account', user_id: user.id, password: deletePassword }),
      });
      let data;
      try {
        data = await res.json();
      } catch {
        alert('服务器响应异常，请稍后重试');
        return;
      }
      if (res.ok && data.success) {
        if (user?.id) localStorage.removeItem(`ddl_chat_${user.id}`);
        localStorage.removeItem('ddl_remembered_email');
        setUser(null);
        localStorage.removeItem('ddl_user');
        sessionStorage.removeItem('ddl_user');
        localStorage.removeItem('ddl_remembered_login');
        resetAllState();
        setShowDeleteConfirm(false);
        setDeletePassword('');
      } else {
        alert(data.error || '注销失败');
      }
    } catch {
      alert('网络错误，请稍后重试');
    }
  };

  const handleLogout = () => {
    // 退出登录时清除所有登录/注册信息，不保留表单残留
    localStorage.removeItem('ddl_remembered_login');
    localStorage.removeItem('ddl_user');
    sessionStorage.removeItem('ddl_user');
    setUser(null);
    resetAllState();
    // 取消推送订阅
    if (pushSubscriptionRef.current && user) {
      pushSubscriptionRef.current.unsubscribe().catch(() => {});
      fetch('/api/push/subscribe', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: user.id }),
      }).catch(() => {});
      pushSubscriptionRef.current = null;
    }
  };

  // Load saved user on mount
  useEffect(() => {
    const savedLocal = localStorage.getItem('ddl_user');
    const savedSession = sessionStorage.getItem('ddl_user');
    const saved = savedLocal || savedSession;
    if (savedLocal) setRememberMe(true);
    else if (savedSession) setRememberMe(false);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.id && parsed.email) {
          // 验证用户在数据库中是否仍然存在（部署清库后旧用户会失效）
          fetch('/api/auth', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'validate', user_id: parsed.id, email: parsed.email })
          }).then(r => r.json()).then(data => {
            if (data.valid) {
              // 用户仍存在，恢复登录态
              setUser(parsed);
            } else {
              // 用户不存在（已清库），清除本地缓存
              localStorage.removeItem('ddl_user');
              sessionStorage.removeItem('ddl_user');
              localStorage.removeItem('ddl_remembered_login');
              localStorage.removeItem('ddl_remembered_email');
            }
          }).catch(() => {
            // 网络错误时仍恢复本地缓存（离线容错）
            setUser(parsed);
          });
        } else {
          localStorage.removeItem('ddl_user');
          sessionStorage.removeItem('ddl_user');
        }
      } catch { localStorage.removeItem('ddl_user'); sessionStorage.removeItem('ddl_user'); }
    }
    // 恢复记住的登录信息
    const rememberedLogin = localStorage.getItem('ddl_remembered_login');
    if (rememberedLogin) {
      try {
        const { email, loginRole: savedRole, teacher_code } = JSON.parse(rememberedLogin);
        if (email) {
          setLoginForm(p => ({ ...p, email, teacher_code: teacher_code || '' }));
          setLoginRole(savedRole || 'student');
          setRememberMe(true);
        }
      } catch { /* ignore */ }
    }
    // 确保页面加载时清除残留的验证码状态
    setVerifyCodeSent(false);
    setDevVerifyCode('');
    setLoginForm(p => ({ ...p, verify_code: '' }));
  }, []);

  const handleCreateDDL = async () => {
    if (isSubmitting) return; // 防止重复提交
    if (!ddlForm.title || !ddlForm.deadline) {
      alert('请填写标题和截止时间');
      return;
    }
    if (!isDeadlineValid(ddlForm.deadline)) {
      alert('截止时间必须晚于当前时间');
      return;
    }
    if (!allRemindersValid(ddlForm.deadline, ddlForm.reminder_times)) {
      alert('存在提醒时间早于当前时间，请修正后再提交');
      return;
    }
    if (createType === 'public' && ddlForm.class_ids.length === 0) {
      alert('请选择至少一个班级');
      return;
    }
    
    setIsSubmitting(true);
    try {
      // 将datetime-local本地时间转为带时区的ISO字符串，确保服务器任何时区都能正确解析
      const deadlineWithTimezone = ddlForm.deadline
        ? new Date(ddlForm.deadline).toISOString()
        : ddlForm.deadline;
      const data = await api.createDdl({
        ...ddlForm,
        deadline: deadlineWithTimezone,
        created_by: user!.id,
        is_public: createType === 'public',
        class_ids: createType === 'public' ? ddlForm.class_ids : [],
        reminder_times: ddlForm.reminder_times,
      });
      
      if (data.error) {
        if (data.code === 'USER_NOT_FOUND') {
          alert('登录已失效，请重新登录');
          setUser(null);
          localStorage.removeItem('ddl_user');
          sessionStorage.removeItem('ddl_user');
          return;
        }
        alert('创建失败: ' + data.error);
        return;
      }
      
      if (data.ddl) {
        setShowCreateDDL(false);
        setDdlForm({ title: '', description: '', course_name: '', deadline: '', priority: 'normal', reminder_days_before: 1, reminder_hours_before: 1, class_ids: [], reminder_times: [{ months: 0, weeks: 0, days: 1, hours: 0 }] });
        if (createType === 'public') fetchPublicDdls();
        fetchMyDdls();
        // 创建DDL后刷新通知和alarm状态
        fetchUnreadCount();
        checkAlarms();
      }
    } catch (err) {
      console.error('Create DDL error:', err);
      alert('创建失败: ' + (err instanceof Error ? err.message : '未知错误'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteDDL = async (id: string) => {
    if (isSubmitting) return;
    const ddl = selectedDdl || myDdls.find(d => d.id === id) || publicDdls.find(d => d.id === id);
    if (!ddl) return;

    // 所有DDL删除都需要确认弹窗
    setDdlDeleteTarget({ id: ddl.id, title: ddl.title });
    setShowDdlDeleteConfirm(true);
  };

  const confirmDeleteDDL = async () => {
    if (!ddlDeleteTarget || !user) return;
    setIsSubmitting(true);
    try {
      const ddl = myDdls.find(d => d.id === ddlDeleteTarget.id) || publicDdls.find(d => d.id === ddlDeleteTarget.id);
      const isPublic = ddl?.is_public ?? false;
      const result = await api.deleteDdl(ddlDeleteTarget.id, isPublic, user.id);
      if (result.error) {
        alert('删除失败: ' + result.error);
      } else {
        await fetchPublicDdls();
        await fetchMyDdls();
        setSelectedDdl(null);
        setDetailView('none');
      }
    } catch (err) {
      alert('删除失败，请重试');
    } finally {
      setShowDdlDeleteConfirm(false);
      setDdlDeleteTarget(null);
      setIsSubmitting(false);
    }
  };

  const handleEditDDL = async () => {
    if (!selectedDdl || !user) return;
    if (editForm.deadline && !isDeadlineValid(editForm.deadline)) {
      alert('截止时间必须晚于当前时间');
      return;
    }
    if (editForm.deadline && !allRemindersValid(editForm.deadline, editForm.reminder_times)) {
      alert('存在提醒时间早于当前时间，请修正后再提交');
      return;
    }
    try {
      // 将datetime-local本地时间转为带时区的ISO字符串
      const deadlineWithTimezone = editForm.deadline
        ? new Date(editForm.deadline).toISOString()
        : editForm.deadline;
      const data = await api.updateDdl(selectedDdl.id, { ...editForm, deadline: deadlineWithTimezone, updated_by: user.id });
      if (data.error) {
        if (data.code === 'USER_NOT_FOUND') {
          alert('登录已失效，请重新登录');
          setUser(null);
          localStorage.removeItem('ddl_user');
          sessionStorage.removeItem('ddl_user');
          return;
        }
        alert('保存失败: ' + data.error);
        return;
      }
      setShowEditDDL(false);
      fetchMyDdls();
      // Refresh detail
      const detail = await api.fetchDdlDetail(selectedDdl.id);
      if (detail.ddl) setSelectedDdl(detail.ddl);
    } catch {
      alert('保存失败，请重试');
    }
  };

  const handleEditPublicDDL = async () => {
    if (!selectedDdl || !user) return;
    if (!isDeadlineValid(editForm.deadline)) {
      alert('截止时间必须晚于当前时间');
      return;
    }
    if (!allRemindersValid(editForm.deadline, editForm.reminder_times)) {
      alert('存在提醒时间早于当前时间，请修正后再提交');
      return;
    }
    // 将datetime-local本地时间转为带时区的ISO字符串
    const deadlineWithTimezone = editForm.deadline
      ? new Date(editForm.deadline).toISOString()
      : editForm.deadline;
    await api.updateDdl(selectedDdl.id, {
      title: editForm.title,
      description: editForm.description,
      course_name: editForm.course_name,
      deadline: deadlineWithTimezone,
      priority: editForm.priority,
      reminder_times: editForm.reminder_times,
      updated_by: user.id,
    });
    setShowEditPublicDDL(false);
    fetchPublicDdls();
    // Refresh detail
    const data = await api.fetchDdlDetail(selectedDdl.id);
    if (data.ddl) setSelectedDdl(data.ddl);
  };

  const handlePostComment = async () => {
    if (!newComment.trim() || !selectedDdl) return;
    await api.postComment({
      ddl_id: selectedDdl.id,
      user_id: user!.id,
      content: newComment,
      parent_id: replyTo?.id || null,
    });
    setNewComment('');
    setReplyTo(null);
    const data = await api.fetchComments(selectedDdl.id);
    if (data.comments) setComments(data.comments);
  };

  const handleRate = async (ddlId: string, score: number) => {
    await api.postRating(ddlId, score);
    const data = await api.fetchRatings(ddlId);
    if (data.avg !== undefined) {
      setRatingData(data);
    }
  };

  const handleToggleComplete = async (ddl: DDL) => {
    if (ddl.subscription) {
      await api.updateSubscription(ddl.id, { is_completed: !ddl.subscription.is_completed });
    }
    setSelectedDdl(prev => prev ? { ...prev, subscription: prev.subscription ? { ...prev.subscription, is_completed: !prev.subscription.is_completed } : prev.subscription } : prev);
    fetchMyDdls();
    fetchPublicDdls();
  };

  const handleAIChat = async () => {
    if (!chatInput.trim() || isStreaming) return;
    const userMsg = chatInput;
    setChatInput('');
    setChatMessages(prev => [...prev, { role: 'user', content: userMsg }]);
    setIsStreaming(true);

    try {
      const history = chatMessages.slice(-10);
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: userMsg, user_id: user!.id, conversation_history: history }),
      });

      const reader = res.body?.getReader();
      const decoder = new TextDecoder();
      let assistantMsg = '';
      let detectedAction: string | null = null;
      let actionSuccess = false;

      setChatMessages(prev => [...prev, { role: 'assistant', content: '', action: null }]);

      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const text = decoder.decode(value, { stream: true });
          const lines = text.split('\n');
          for (const line of lines) {
            if (line.startsWith('data: ')) {
              try {
                const parsed = JSON.parse(line.slice(6));
                if (parsed.action) {
                  detectedAction = parsed.action;
                }
                if (parsed.content) {
                  assistantMsg += parsed.content;
                  // 检测操作结果关键词
                  if (detectedAction) {
                    if (assistantMsg.includes('成功') || assistantMsg.includes('已完成') || assistantMsg.includes('已创建') || assistantMsg.includes('已订阅') || assistantMsg.includes('已删除') || assistantMsg.includes('已更新') || assistantMsg.includes('已取消')) {
                      actionSuccess = true;
                    } else if (assistantMsg.includes('失败') || assistantMsg.includes('不能') || assistantMsg.includes('无法') || assistantMsg.includes('错误') || assistantMsg.includes('权限')) {
                      actionSuccess = false;
                    }
                  }
                  setChatMessages(prev => {
                    const updated = [...prev];
                    updated[updated.length - 1] = { role: 'assistant', content: assistantMsg, action: detectedAction, actionSuccess };
                    return updated;
                  });
                }
              } catch { /* ignore parse errors */ }
            }
          }
        }
      }

      // 操作成功后刷新DDL数据
      if (detectedAction && actionSuccess) {
        fetchMyDdls();
        fetchPublicDdls();
        api.fetchNotifications();
      }
    } catch (err) {
      setChatMessages(prev => [...prev, { role: 'assistant', content: '抱歉，AI暂时无法回复，请稍后再试。' }]);
    }
    setIsStreaming(false);
  };

  const openDdlDetail = async (ddl: DDL) => {
    setSelectedDdl(ddl);
    setDetailView('detail');
    // Fetch comments if public
    if (ddl.is_public) {
      const cData = await api.fetchComments(ddl.id);
      if (cData.comments) setComments(cData.comments);
      const rData = await api.fetchRatings(ddl.id);
      if (rData.avg !== undefined) setRatingData(rData);
      if (rData.my_rating !== null) setMyScore(rData.my_rating);
    }
  };

  const handleLongPressStart = (ddl: DDL) => {
    longPressTimer.current = setTimeout(() => {
      setLongPressDdl(ddl);
      if (navigator.vibrate) navigator.vibrate(50);
    }, 800);
  };

  const handleSubscribe = async (ddl: DDL) => {
    // 打开自定义提醒弹窗，让用户自己设置提醒时间
    setCustomReminderTarget(ddl);
    setCustomReminderTimes([{ months: 0, weeks: 0, days: 1, hours: 0 }]);
    setShowCustomReminderModal(true);
  };

  const handleCustomReminderSubmit = async () => {
    if (!customReminderTarget) return;
    if (customReminderTarget.deadline && !allRemindersValid(customReminderTarget.deadline, customReminderTimes)) {
      alert('提醒时间不合理，请修正后再提交');
      return;
    }
    const days = customReminderTimes.reduce((s, rt) => s + rt.months * 30 + rt.weeks * 7 + rt.days, 0);
    const hours = customReminderTimes.reduce((s, rt) => s + rt.hours, 0);
    await api.subscribe(customReminderTarget.id, days, hours, customReminderTimes);
    setShowCustomReminderModal(false);
    setCustomReminderTarget(null);
    fetchMyDdls();
    fetchPublicDdls();
    // 订阅后刷新通知和alarm状态
    fetchUnreadCount();
    checkAlarms();
  };

  const handleUnsubscribe = async (ddlId: string) => {
    try {
      const res = await fetch(`/api/ddl/${ddlId}/subscribe?user_id=${user!.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        alert('已恢复默认提醒，DDL仍会按老师设置的时间提醒你');
      } else {
        alert(data.error || '操作失败');
      }
    } catch {
      alert('操作失败');
    }
    fetchMyDdls();
    fetchPublicDdls();
  };

  const handleSendVerifyCode = async (type: 'reset_password' | 'register' = 'reset_password') => {
    if (!loginForm.email) { setAuthError('请输入邮箱'); return; }
    try {
      setAuthError('');
      setDevVerifyCode('');
      const res = await fetch('/api/verify-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'send', email: loginForm.email, type }),
      });
      const data = await res.json();
      if (!res.ok) { setAuthError(data.error || '发送失败'); return; }
      setVerifyCodeSent(true);
      const cooldownKey = `${type}_${loginRole}`;
      setCodeCooldown(prev => ({ ...prev, [cooldownKey]: 60 }));
      if (data.dev_code) { setDevVerifyCode(data.dev_code); setLoginForm(p => ({ ...p, verify_code: data.dev_code })); }
      const timer = setInterval(() => {
        setCodeCooldown(prev => { const cur = prev[cooldownKey] ?? 0; if (cur <= 1) { clearInterval(timer); const next = { ...prev }; delete next[cooldownKey]; return next; } return { ...prev, [cooldownKey]: cur - 1 }; });
      }, 1000);
    } catch { setAuthError('发送失败，请重试'); }
  };

  const handleLongPressEnd = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handleAddToMyDDL = async (ddl: DDL) => {
    setLongPressDdl(null);
    if (ddl.is_public) {
      // 打开自定义提醒弹窗
      handleSubscribe(ddl);
    } else {
      // Create a private copy
      await api.createDdl({
        title: ddl.title,
        description: ddl.description,
        course_name: ddl.course_name,
        deadline: ddl.deadline,
        created_by: user!.id,
        is_public: false,
        priority: ddl.priority,
        reminder_days_before: user?.default_reminder_days ?? 1,
        reminder_hours_before: user?.default_reminder_hours ?? 0,
        reminder_times: [{ months: 0, weeks: 0, days: user?.default_reminder_days ?? 1, hours: user?.default_reminder_hours ?? 0 }],
      });
      fetchMyDdls();
      setActiveTab('my');
    }
  };

  const playAlarmSound = () => {
    try {
      const ctx = new AudioContext();
      const playChime = (startTime: number, freq: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.frequency.value = freq;
        osc.type = 'sine';
        // 柔和渐入渐出：快速起音 + 缓慢衰减
        gain.gain.setValueAtTime(0, startTime);
        gain.gain.linearRampToValueAtTime(0.15, startTime + 0.05);
        gain.gain.exponentialRampToValueAtTime(0.001, startTime + 1.2);
        osc.start(startTime);
        osc.stop(startTime + 1.2);
      };
      const now = ctx.currentTime;
      // 两声柔和钟声，间隔0.6秒，低频更温和
      playChime(now, 523.25);       // C5 温和
      playChime(now + 0.6, 659.25); // E5 悦耳
      // 自动关闭 AudioContext
      setTimeout(() => { ctx.close(); }, 2500);
    } catch { /* audio not available */ }
  };

  useEffect(() => {
    if (activeAlarm) playAlarmSound();
  }, [activeAlarm]);

  // ==================== LOGIN SCREEN ====================
  if (!user) {
    const resetAuthForm = () => { setLoginForm({ email: '', password: '', name: '', role: 'student', verify_code: '', teacher_code: '', newPassword: '' }); setVerifyCodeSent(false); setDevVerifyCode(''); setLoginRole('student'); };
    const switchToLogin = () => { setIsRegister(false); setIsForgotPassword(false); setResetSuccess(false); setAuthError(''); setRegisteredTeacherCode(''); resetAuthForm(); };
    const switchToRegister = () => { setIsRegister(true); setIsForgotPassword(false); setResetSuccess(false); setAuthError(''); setRegisteredTeacherCode(''); resetAuthForm(); };
    const switchToForgot = () => { setIsForgotPassword(true); setIsRegister(false); setResetSuccess(false); setAuthError(''); setRegisteredTeacherCode(''); resetAuthForm(); };

    const inputStyle = { width: '100%', paddingTop: '12px', paddingBottom: '12px', paddingLeft: '16px', paddingRight: '16px', borderRadius: '12px', border: '1px solid #E2E8F0', marginBottom: '12px', fontSize: '15px', outline: 'none', transition: 'border-color 0.2s' } as const;
    const btnPrimary = { width: '100%', padding: '14px', borderRadius: '12px', border: 'none', background: '#F59E0B', color: '#fff', fontSize: '16px', fontWeight: 600, cursor: 'pointer', transition: 'opacity 0.2s' } as const;
    const roleBtn = (active: boolean) => ({ flex: 1, padding: '12px', borderRadius: '12px', border: active ? '2px solid #F59E0B' : '1px solid #E2E8F0', background: active ? '#FEF3C7' : '#fff', fontSize: '14px', fontWeight: 600, color: active ? '#92400E' : '#64748B', cursor: 'pointer', transition: 'all 0.2s' }) as const;
    const codeBtnBase = { padding: '12px 16px', borderRadius: '12px', border: '1px solid #F59E0B', fontSize: '13px', fontWeight: 600, whiteSpace: 'nowrap', minWidth: '110px', transition: 'all 0.2s' } as const;
    const clearEmailBtn = () => { setVerifyCodeSent(false); setLoginForm(p => ({ ...p, verify_code: '' })); setDevVerifyCode(''); setAuthError(''); };

    return (
      <div className="app-container" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '100dvh', padding: '24px', background: '#FAFAFA' }}>
        <div style={{ textAlign: 'center', marginBottom: '36px' }}>
          <div style={{ width: '72px', height: '72px', borderRadius: '20px', background: '#F59E0B', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px', fontSize: '32px', fontWeight: 700, color: '#fff', boxShadow: '0 4px 16px rgba(245,158,11,0.3)' }}>D</div>
          <h1 style={{ fontSize: '28px', fontWeight: 700, color: '#1E1E2E', marginBottom: '6px' }}>DDL</h1>
          <p style={{ fontSize: '14px', color: '#64748B' }}>截止日期管理，轻松规划每一天</p>
        </div>
        <div style={{ width: '100%', maxWidth: '320px' }}>

          {/* ===== 注册成功显示老师ID ===== */}
          {registeredTeacherCode ? (
            <>
              <div style={{ textAlign: 'center', padding: '24px 0' }}>
                <div style={{ width: '64px', height: '64px', borderRadius: '50%', background: '#ECFDF5', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px', fontSize: '28px', color: '#10B981' }}>&#10003;</div>
                <p style={{ fontSize: '18px', fontWeight: 600, color: '#1E1E2E', marginBottom: '16px' }}>注册成功</p>
                <div style={{ background: '#FEF3C7', borderRadius: '12px', padding: '16px', marginBottom: '12px' }}>
                  <p style={{ fontSize: '13px', color: '#92400E', marginBottom: '8px' }}>您的老师ID（请妥善保管）</p>
                  <p style={{ fontSize: '28px', fontWeight: 700, color: '#D97706', letterSpacing: '4px', margin: 0 }}>{registeredTeacherCode}</p>
                </div>
                <p style={{ fontSize: '13px', color: '#64748B' }}>登录时需要使用此ID</p>
              </div>
              <button onClick={switchToLogin} style={btnPrimary}>去登录</button>
            </>
          ) : resetSuccess ? (
            <>
              <div style={{ textAlign: 'center', padding: '24px 0' }}>
                <div style={{ width: '64px', height: '64px', borderRadius: '50%', background: '#ECFDF5', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px', fontSize: '28px', color: '#10B981' }}>&#10003;</div>
                <p style={{ fontSize: '18px', fontWeight: 600, color: '#1E1E2E', marginBottom: '8px' }}>密码重置成功</p>
                <p style={{ fontSize: '13px', color: '#64748B' }}>请使用新密码登录</p>
              </div>
              <button onClick={switchToLogin} style={btnPrimary}>去登录</button>
            </>
          ) : isForgotPassword ? (
            /* ===== 忘记密码 ===== */
            <>
              <h2 style={{ fontSize: '20px', fontWeight: 600, color: '#1E1E2E', marginBottom: '20px' }}>重置密码</h2>

              {/* 邮箱 + 验证码锁定提示 */}
              <div style={{ position: 'relative', marginBottom: verifyCodeSent ? '4px' : '12px' }}>
                <input type="email" placeholder="注册邮箱" value={loginForm.email}
                  onChange={e => { setLoginForm(p => ({ ...p, email: e.target.value })); setAuthError(''); }}
                  disabled={verifyCodeSent}
                  autoComplete="off"
                  style={{ ...inputStyle, ...(verifyCodeSent ? { background: '#F1F5F9', color: '#64748B', cursor: 'not-allowed', paddingRight: '60px' } : {}), marginBottom: 0 } as React.CSSProperties} />
                {verifyCodeSent && (
                  <button onClick={clearEmailBtn}
                    style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', background: '#FEF3C7', border: '1px solid #F59E0B', borderRadius: '6px', color: '#92400E', fontSize: '12px', fontWeight: 600, cursor: 'pointer', padding: '4px 10px' }}>
                    重选
                  </button>
                )}
              </div>
              {verifyCodeSent && (
                <p style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '12px', paddingLeft: '4px' }}>验证码已发送至该邮箱，如需更换请点"重选"</p>
              )}

              {/* 验证码输入 + 发送按钮 */}
              <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
                <input type="text" placeholder="验证码" value={loginForm.verify_code}
                  onChange={e => { setLoginForm(p => ({ ...p, verify_code: e.target.value })); setAuthError(''); }}
                  maxLength={6}
                  style={{ ...inputStyle, marginBottom: 0, flex: 1, letterSpacing: '4px', textAlign: 'center' } as React.CSSProperties} />
                <button onClick={() => handleSendVerifyCode('reset_password')} disabled={(codeCooldown['reset_password'] ?? 0) > 0}
                  style={{ ...codeBtnBase, background: (codeCooldown['reset_password'] ?? 0) > 0 ? '#F1F5F9' : '#FEF3C7', color: (codeCooldown['reset_password'] ?? 0) > 0 ? '#94A3B8' : '#92400E', cursor: (codeCooldown['reset_password'] ?? 0) > 0 ? 'not-allowed' : 'pointer' }}>
                  {(codeCooldown['reset_password'] ?? 0) > 0 ? `${codeCooldown['reset_password']}s后重发` : verifyCodeSent ? '重新发送' : '发送验证码'}
                </button>
              </div>
              {devVerifyCode && (
                <div style={{ background: '#FEF3C7', border: '1px dashed #F59E0B', borderRadius: '8px', padding: '10px 14px', marginBottom: '12px', textAlign: 'center' }}>
                  <span style={{ fontSize: '12px', color: '#92400E' }}>验证码：</span>
                  <span style={{ fontSize: '20px', fontWeight: 700, letterSpacing: '6px', color: '#1E1E2E' }}>{devVerifyCode}</span>
                </div>
              )}
              <input type="password" placeholder="新密码（至少6位）" value={loginForm.newPassword}
                onChange={e => { setLoginForm(p => ({ ...p, newPassword: e.target.value })); setAuthError(''); }}
                autoComplete="new-password"
                style={inputStyle} />
              <button onClick={handleAuth} style={btnPrimary}>重置密码</button>
              <div style={{ display: 'flex', justifyContent: 'center', marginTop: '20px', fontSize: '14px' }}>
                <p onClick={switchToLogin} style={{ color: '#F59E0B', cursor: 'pointer', margin: 0 }}>&larr; 返回登录</p>
              </div>
            </>
          ) : !isRegister ? (
            /* ===== 登录页 ===== */
            <>
              <div style={{ display: 'flex', gap: '10px', marginBottom: '20px' }}>
                <button onClick={() => { setLoginRole('student'); setLoginForm({ email: '', password: '', name: '', role: 'student', verify_code: '', teacher_code: '', newPassword: '' }); setAuthError(''); }} style={roleBtn(loginRole === 'student')}>
                  学生登录
                </button>
                <button onClick={() => { setLoginRole('teacher'); setLoginForm({ email: '', password: '', name: '', role: 'teacher', verify_code: '', teacher_code: '', newPassword: '' }); setAuthError(''); }} style={roleBtn(loginRole === 'teacher')}>
                  老师登录
                </button>
              </div>

              {loginRole === 'teacher' && (
                <input type="text" placeholder="老师ID" value={loginForm.teacher_code}
                  onChange={e => { setLoginForm(p => ({ ...p, teacher_code: e.target.value.toUpperCase() })); setAuthError(''); }}
                  maxLength={6}
                  style={{ ...inputStyle, letterSpacing: '3px', textAlign: 'center', fontWeight: 600 } as React.CSSProperties} />
              )}

              <input type="email" placeholder="邮箱" value={loginForm.email}
                onChange={e => { setLoginForm(p => ({ ...p, email: e.target.value })); setAuthError(''); }}
                autoComplete="email"
                style={inputStyle} />
              <input type="password" placeholder="密码" value={loginForm.password}
                onChange={e => { setLoginForm(p => ({ ...p, password: e.target.value })); setAuthError(''); }}
                autoComplete="current-password"
                style={inputStyle} />
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13px', color: '#64748B', alignSelf: 'flex-start', userSelect: 'none', marginBottom: '16px' }}>
                <input type="checkbox" checked={rememberMe} onChange={e => setRememberMe(e.target.checked)}
                  style={{ width: '16px', height: '16px', accentColor: '#F59E0B', cursor: 'pointer' }} />
                记住我
              </label>
              <button onClick={handleAuth} style={btnPrimary}>登录</button>

              <div style={{ display: 'flex', justifyContent: 'center', gap: '24px', marginTop: '20px', fontSize: '14px' }}>
                <p onClick={switchToRegister} style={{ color: '#F59E0B', cursor: 'pointer', margin: 0, fontWeight: 500 }}>没有账号？去注册</p>
                <p onClick={switchToForgot} style={{ color: '#64748B', cursor: 'pointer', margin: 0 }}>忘记密码</p>
              </div>
            </>
          ) : (
            /* ===== 注册页 ===== */
            <>
              <div style={{ display: 'flex', gap: '10px', marginBottom: '20px' }}>
                <button onClick={() => { setLoginRole('student'); setAuthError(''); }} style={roleBtn(loginRole === 'student')}>
                  学生注册
                </button>
                <button onClick={() => { setLoginRole('teacher'); setAuthError(''); }} style={roleBtn(loginRole === 'teacher')}>
                  老师注册
                </button>
              </div>

              <input type="text" placeholder="姓名" value={loginForm.name}
                onChange={e => { setLoginForm(p => ({ ...p, name: e.target.value })); setAuthError(''); }}
                autoComplete="off"
                style={inputStyle} />

              {/* 邮箱 + 验证码锁定提示 */}
              <div style={{ position: 'relative', marginBottom: verifyCodeSent ? '4px' : '12px' }}>
                <input type="email" placeholder="邮箱" value={loginForm.email}
                  onChange={e => { setLoginForm(p => ({ ...p, email: e.target.value })); setAuthError(''); }}
                  disabled={verifyCodeSent}
                  autoComplete="off"
                  style={{ ...inputStyle, ...(verifyCodeSent ? { background: '#F1F5F9', color: '#64748B', cursor: 'not-allowed', paddingRight: '60px' } : {}), marginBottom: 0 } as React.CSSProperties} />
                {verifyCodeSent && (
                  <button onClick={clearEmailBtn}
                    style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', background: '#FEF3C7', border: '1px solid #F59E0B', borderRadius: '6px', color: '#92400E', fontSize: '12px', fontWeight: 600, cursor: 'pointer', padding: '4px 10px' }}>
                    重选
                  </button>
                )}
              </div>
              {verifyCodeSent && (
                <p style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '12px', paddingLeft: '4px' }}>验证码已发送至该邮箱，如需更换请点"重选"</p>
              )}

              {/* 验证码输入 + 发送按钮 */}
              <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
                <input type="text" placeholder="邮箱验证码" value={loginForm.verify_code}
                  onChange={e => { setLoginForm(p => ({ ...p, verify_code: e.target.value })); setAuthError(''); }}
                  maxLength={6}
                  style={{ ...inputStyle, marginBottom: 0, flex: 1, letterSpacing: '4px', textAlign: 'center' } as React.CSSProperties} />
                <button onClick={() => handleSendVerifyCode('register')} disabled={(codeCooldown[`register_${loginRole}`] ?? 0) > 0}
                  style={{ ...codeBtnBase, background: (codeCooldown[`register_${loginRole}`] ?? 0) > 0 ? '#F1F5F9' : '#FEF3C7', color: (codeCooldown[`register_${loginRole}`] ?? 0) > 0 ? '#94A3B8' : '#92400E', cursor: (codeCooldown[`register_${loginRole}`] ?? 0) > 0 ? 'not-allowed' : 'pointer' }}>
                  {(codeCooldown[`register_${loginRole}`] ?? 0) > 0 ? `${codeCooldown[`register_${loginRole}`]}s后重发` : verifyCodeSent ? '重新发送' : '发送验证码'}
                </button>
              </div>
              {devVerifyCode && (
                <div style={{ background: '#FEF3C7', border: '1px dashed #F59E0B', borderRadius: '8px', padding: '10px 14px', marginBottom: '12px', textAlign: 'center' }}>
                  <span style={{ fontSize: '12px', color: '#92400E' }}>验证码：</span>
                  <span style={{ fontSize: '20px', fontWeight: 700, letterSpacing: '6px', color: '#1E1E2E' }}>{devVerifyCode}</span>
                </div>
              )}

              <input type="password" placeholder="密码（至少6位）" value={loginForm.password}
                onChange={e => { setLoginForm(p => ({ ...p, password: e.target.value })); setAuthError(''); }}
                autoComplete="new-password"
                style={inputStyle} />

              {loginRole === 'teacher' && (
                <div style={{ background: '#EFF6FF', borderRadius: '12px', padding: '12px', marginBottom: '12px', border: '1px solid #BFDBFE' }}>
                  <p style={{ fontSize: '13px', color: '#1E40AF', margin: 0, lineHeight: 1.5 }}>
                    老师注册需完成邮箱验证，注册成功后系统将自动分配老师ID，请妥善保管。
                  </p>
                </div>
              )}

              <button onClick={handleAuth} style={btnPrimary}>注册</button>

              <div style={{ display: 'flex', justifyContent: 'center', marginTop: '20px', fontSize: '14px' }}>
                <p onClick={switchToLogin} style={{ color: '#F59E0B', cursor: 'pointer', margin: 0, fontWeight: 500 }}>&larr; 已有账号？去登录</p>
              </div>
            </>
          )}

          {authError && (
            <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: '10px', padding: '12px 16px', marginTop: '16px', textAlign: 'center' }}>
              <p style={{ color: '#DC2626', fontSize: '13px', margin: 0, lineHeight: 1.5 }}>{authError}</p>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==================== ALARM OVERLAY ====================
  const alarmOverlay = activeAlarm && (
    <div className="alarm-overlay">
      <div className="alarm-icon"><Icons.Alarm /></div>
      <h2 style={{ color: '#fff', fontSize: '20px', fontWeight: 700, marginTop: '24px' }}>DDL 提醒</h2>
      <p style={{ color: '#FED7AA', fontSize: '16px', marginTop: '12px', textAlign: 'center', maxWidth: '280px' }}>
        {activeAlarm.message}
      </p>
      {activeAlarm.ddls && (
        <p style={{ color: '#94A3B8', fontSize: '13px', marginTop: '8px' }}>
          截止: {formatDeadline(activeAlarm.ddls.deadline)}
        </p>
      )}
      <button onClick={() => { if (activeAlarm) dismissAlarm(activeAlarm); }}
        style={{ marginTop: '32px', padding: '12px 40px', borderRadius: '12px', border: 'none', background: '#F59E0B', color: '#fff', fontSize: '16px', fontWeight: 600, cursor: 'pointer' }}>
        知道了 ({alarmShowCount}/{MAX_ALARM_SHOWS})
      </button>
    </div>
  );

  // ==================== DDL CARD COMPONENT ====================
  const renderDDLCard = (ddl: DDL, enableLongPress = true) => {
    const expired = isExpired(ddl.deadline);
    const isCompleted = ddl.subscription?.is_completed || (!ddl.is_public && ddl.is_completed);
    const countdown = getCountdown(ddl.deadline);
    const priority = getPriorityTag(ddl.priority);

    return (
      <div key={ddl.id}
        className={`ddl-card priority-${ddl.priority} ${expired ? 'expired' : ''} ${isCompleted ? 'completed' : ''}`}
        onClick={() => openDdlDetail(ddl)}
        onTouchStart={enableLongPress ? () => handleLongPressStart(ddl) : undefined}
        onTouchEnd={enableLongPress ? handleLongPressEnd : undefined}
        onMouseDown={enableLongPress ? () => handleLongPressStart(ddl) : undefined}
        onMouseUp={enableLongPress ? handleLongPressEnd : undefined}
        onMouseLeave={enableLongPress ? handleLongPressEnd : undefined}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '6px' }}>
          <h3 className="ddl-title" style={{ fontSize: '15px', fontWeight: 600, flex: 1, marginRight: '8px', lineHeight: '1.4' }}>{ddl.title}</h3>
          <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>
            {ddl.is_public ? (
              <span className="tag-chip tag-normal" style={{ fontSize: '10px' }}>公有</span>
            ) : (
              <span className="tag-chip tag-private" style={{ fontSize: '10px' }}><Icons.Lock /> 私有</span>
            )}
            <span className={`tag-chip ${priority.className}`}>{priority.label}</span>
          </div>
        </div>
        {ddl.course_name && (
          <div style={{ fontSize: '12px', color: '#64748B', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
            {ddl.course_name}
          </div>
        )}
        {/* 班级信息 - 公有DDL显示班级 */}
        {ddl.is_public && ddl.classes && (
          <div style={{ fontSize: '11px', color: '#8B5CF6', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <Icons.Users />
            {ddl.classes.name}
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: '#64748B' }}>
            <Icons.Clock />
            {formatDeadline(ddl.deadline)}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            {expired ? (
              <span className="tag-chip tag-expired" style={{ fontSize: '11px' }}>已结束</span>
            ) : (
              <span style={{ fontSize: '12px', fontWeight: 600, color: countdown.urgent ? '#EF4444' : '#64748B' }}>
                {countdown.text}
              </span>
            )}
            {/* 已完成标记 - 只显示状态图标，不可点击 */}
            {(ddl.subscription?.is_completed || (!ddl.is_public && ddl.is_completed)) && (
              <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center',
                width: '20px', height: '20px', borderRadius: '50%', background: '#10B981', flexShrink: 0 }}>
                <svg width="11" height="11" viewBox="0 0 12 12" fill="none"><path d="M2 6L5 9L10 3" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
              </span>
            )}
          </div>
        </div>
        {ddl.is_public && ddl.rating_info && ddl.rating_info.count > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '6px' }}>
            {renderStars(ddl.rating_info.avg, 12)}
            <span style={{ fontSize: '12px', fontWeight: 600, color: '#F59E0B' }}>{ddl.rating_info.avg}</span>
            <span style={{ fontSize: '11px', color: '#94A3B8' }}>({ddl.rating_info.count}人评)</span>
          </div>
        )}
        {/* 已完成标签 */}
        {(ddl.subscription?.is_completed || (!ddl.is_public && ddl.is_completed)) && (
          <div style={{ marginTop: '6px' }}>
            <span className="tag-chip tag-completed" style={{ fontSize: '11px' }}><Icons.Check /> 已完成</span>
          </div>
        )}
        {/* 公有DDL未订阅 → 显示自定义提醒按钮 */}
        {ddl.is_public && !ddl.subscription && user?.role === 'student' && (
          <div style={{ marginTop: '6px' }}>
            <button onClick={(e) => { e.stopPropagation(); handleSubscribe(ddl); }}
              style={{ fontSize: '12px', color: '#F59E0B', background: '#FEF3C7', border: 'none', borderRadius: '6px', padding: '2px 8px', cursor: 'pointer', fontWeight: 600 }}>
              自定义提醒
            </button>
          </div>
        )}
        {/* 公有DDL已订阅 → 显示已自定义+取消按钮 */}
        {ddl.is_public && ddl.subscription && !ddl.subscription.is_completed && user?.role === 'student' && (
          <div style={{ marginTop: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '11px', color: '#10B981', fontWeight: 500 }}>已自定义提醒</span>
            <button onClick={(e) => { e.stopPropagation(); handleUnsubscribe(ddl.id); }}
              style={{ fontSize: '11px', color: '#64748B', background: 'transparent', border: '1px solid #E2E8F0', borderRadius: '4px', padding: '1px 6px', cursor: 'pointer' }}>
              恢复默认
            </button>
          </div>
        )}
      </div>
    );
  };

  // ==================== DETAIL VIEW ====================
  const renderDetailView = () => {
    if (!selectedDdl || detailView === 'none') return null;
    const ddl = selectedDdl;
    const expired = isExpired(ddl.deadline);
    const isCompleted = ddl.subscription?.is_completed || false;
    const countdown = getCountdown(ddl.deadline);
    const priority = getPriorityTag(ddl.priority);

    return (
      <div style={{ position: 'fixed', inset: 0, background: '#F8FAFC', zIndex: 150, maxWidth: '480px', margin: '0 auto', overflowY: 'auto' }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', padding: '12px 16px', background: '#fff', borderBottom: '1px solid #E2E8F0', position: 'sticky', top: 0, zIndex: 10 }}>
          <button onClick={() => { setDetailView('none'); setSelectedDdl(null); }} style={{ border: 'none', background: 'none', cursor: 'pointer', padding: '4px', display: 'flex' }}>
            <Icons.Back />
          </button>
          <h2 style={{ flex: 1, fontSize: '17px', fontWeight: 600, marginLeft: '8px' }}>
            {ddl.is_public ? '公有DDL' : '私有DDL'}
          </h2>
          {/* 私有DDL编辑按钮 */}
          {!ddl.is_public && !expired && (
            <button onClick={() => { setEditForm({ title: ddl.title, description: ddl.description || '', course_name: ddl.course_name || '', deadline: ddl.deadline.slice(0, 16), priority: ddl.priority, reminder_days_before: ddl.reminder_days_before ?? 1, reminder_hours_before: ddl.reminder_hours_before ?? 1, class_ids: [], reminder_times: ddl.reminder_times?.map((r: { months?: number; weeks?: number; days?: number; hours?: number }) => ({ months: r.months || 0, weeks: r.weeks || 0, days: r.days || 0, hours: r.hours || 0 })) || [{ months: 0, weeks: 0, days: 1, hours: 0 }] }); setShowEditDDL(true); }}
              style={{ border: 'none', background: '#FEF3C7', borderRadius: '8px', padding: '6px 10px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '13px', color: '#92400E', fontWeight: 500 }}>
              <Icons.Edit /> 编辑
            </button>
          )}
          {/* 公有DDL编辑按钮 - 仅老师可见 */}
          {ddl.is_public && !expired && user?.role === 'teacher' && ddl.created_by === user?.id && (
            <button onClick={() => { setEditForm({ title: ddl.title, description: ddl.description || '', course_name: ddl.course_name || '', deadline: ddl.deadline.slice(0, 16), priority: ddl.priority, reminder_days_before: ddl.reminder_days_before ?? 1, reminder_hours_before: ddl.reminder_hours_before ?? 1, class_ids: [], reminder_times: ddl.reminder_times?.map((r: { months?: number; weeks?: number; days?: number; hours?: number }) => ({ months: r.months || 0, weeks: r.weeks || 0, days: r.days || 0, hours: r.hours || 0 })) || [{ months: 0, weeks: 0, days: 1, hours: 0 }] }); setShowEditPublicDDL(true); }}
              style={{ border: 'none', background: '#FEF3C7', borderRadius: '8px', padding: '6px 10px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '13px', color: '#92400E', fontWeight: 500 }}>
              <Icons.Edit /> 编辑
            </button>
          )}
        </div>

        {/* DDL Info */}
        <div style={{ padding: '16px' }}>
          <div className={`ddl-card priority-${ddl.priority} ${expired ? 'expired' : ''} ${isCompleted ? 'completed' : ''}`} style={{ marginBottom: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '8px' }}>
              <h2 style={{ fontSize: '18px', fontWeight: 700, flex: 1, marginRight: '8px' }}>{ddl.title}</h2>
              <span className={`tag-chip ${priority.className}`}>{priority.label}</span>
            </div>
            {ddl.course_name && <div style={{ fontSize: '14px', color: '#64748B', marginBottom: '6px' }}>{ddl.course_name}</div>}
            {/* 班级信息 */}
            {ddl.is_public && ddl.classes && (
              <div style={{ fontSize: '13px', color: '#8B5CF6', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <Icons.Users /> 班级: {ddl.classes.name}
              </div>
            )}
            {ddl.description && <div style={{ fontSize: '14px', color: '#475569', marginBottom: '8px', lineHeight: '1.6', whiteSpace: 'pre-wrap' }}>{ddl.description}</div>}
            {/* 修改提示 - 仅公有DDL被老师修改后，学生端显示 */}
            {ddl.updated_at && ddl.is_public && ddl.created_by !== user?.id && (
              <div style={{ fontSize: '12px', color: '#6366F1', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '4px', background: '#EEF2FF', borderRadius: '6px', padding: '4px 8px' }}>
                ✏️ 老师已修改此DDL
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '10px', padding: '10px', background: isCompleted ? '#D1FAE5' : expired ? '#FEE2E2' : '#FEF3C7', borderRadius: '8px' }}>
              <div>
                <div style={{ fontSize: '12px', color: '#64748B' }}>截止时间</div>
                <div style={{ fontSize: '15px', fontWeight: 600 }}>{formatDeadline(ddl.deadline)}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                {isCompleted ? (
                  <span style={{ fontSize: '16px', fontWeight: 700, color: '#10B981' }}>已完成</span>
                ) : expired ? (
                  <span style={{ fontSize: '16px', fontWeight: 700, color: '#EF4444' }}>已结束</span>
                ) : (
                  <span style={{ fontSize: '16px', fontWeight: 700, color: countdown.urgent ? '#EF4444' : '#F59E0B' }}>{countdown.text}</span>
                )}
              </div>
            </div>
            {/* 提醒时间 */}
            {!expired && ddl.reminder_times && ddl.reminder_times.length > 0 && (
              <div style={{ marginTop: '10px', padding: '10px', background: '#F0FDF4', borderRadius: '8px' }}>
                <div style={{ fontSize: '12px', color: '#64748B', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <Icons.Alarm /> 提醒时间
                </div>
                {calcReminderDates(ddl.deadline, ddl.reminder_times).map((r, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 0', opacity: r.past ? 0.45 : 1 }}>
                    <span style={{ fontSize: '13px', color: r.past ? '#94A3B8' : '#1E1E2E' }}>
                      {r.date.getMonth() + 1}/{r.date.getDate()} {r.date.getHours().toString().padStart(2, '0')}:{r.date.getMinutes().toString().padStart(2, '0')}
                    </span>
                    <span style={{ fontSize: '12px', color: r.past ? '#94A3B8' : '#10B981', fontWeight: 500 }}>
                      {r.past ? '已过' : r.label}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {ddl.attachment_urls && ddl.attachment_urls.length > 0 && (
              <div style={{ marginTop: '10px' }}>
                <div style={{ fontSize: '12px', color: '#64748B', marginBottom: '4px' }}>附件</div>
                {(ddl.attachment_urls as string[]).map((url, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', color: '#3B82F6', padding: '4px 0' }}>
                    <Icons.File /> <a href={url} target="_blank" rel="noopener noreferrer" style={{ color: '#3B82F6' }}>附件 {i + 1}</a>
                  </div>
                ))}
              </div>
            )}
            {ddl.users && <div style={{ fontSize: '12px', color: '#94A3B8', marginTop: '8px' }}>发布者: {ddl.users.name}</div>}
          </div>

          {/* Customize reminder (public, not subscribed) */}
          {ddl.is_public && !ddl.subscription && !expired && user?.role === 'student' && (
            <button onClick={(e) => { e.stopPropagation(); handleSubscribe(ddl); }}
              style={{ width: '100%', padding: '12px', borderRadius: '10px', border: 'none', background: '#F59E0B', color: '#fff', fontSize: '15px', fontWeight: 600, cursor: 'pointer', marginBottom: '12px' }}>
              自定义提醒时间
            </button>
          )}

          {/* Already customized: show restore default button */}
          {ddl.is_public && ddl.subscription && !expired && user?.role === 'student' && (
            <button onClick={() => handleUnsubscribe(ddl.id)}
              style={{ width: '100%', padding: '10px', borderRadius: '10px', border: '1px solid #E2E8F0', background: '#F8FAFC', color: '#64748B', fontSize: '13px', fontWeight: 500, cursor: 'pointer', marginBottom: '12px' }}>
              已自定义提醒 · 恢复默认提醒
            </button>
          )}

          {/* Complete toggle for subscribed DDLs */}
          {ddl.subscription && (
            <button onClick={() => handleToggleComplete(ddl)}
              style={{ width: '100%', padding: '12px', borderRadius: '10px', border: 'none', background: ddl.subscription.is_completed ? '#10B981' : '#FEF3C7', color: ddl.subscription.is_completed ? '#fff' : '#92400E', fontSize: '15px', fontWeight: 600, cursor: 'pointer', marginBottom: '12px' }}>
              {ddl.subscription.is_completed ? '取消完成' : '标记完成'}
            </button>
          )}

          {/* Delete DDL */}
          {/* 私有DDL：创建者可删除 */}
          {!ddl.is_public && (
            <button onClick={() => handleDeleteDDL(ddl.id)} disabled={isSubmitting}
              style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #FCA5A5', background: isSubmitting ? '#E5E7EB' : '#FEF2F2', color: '#DC2626', fontSize: '15px', fontWeight: 600, cursor: isSubmitting ? 'not-allowed' : 'pointer', marginBottom: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
              <Icons.Trash /> {isSubmitting ? '删除中...' : '删除此DDL'}
            </button>
          )}
          {/* 公有DDL：发布者(老师)可删除 */}
          {ddl.is_public && user?.role === 'teacher' && ddl.created_by === user.id && (
            <button onClick={() => handleDeleteDDL(ddl.id)} disabled={isSubmitting}
              style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #FCA5A5', background: isSubmitting ? '#E5E7EB' : '#FEF2F2', color: '#DC2626', fontSize: '15px', fontWeight: 600, cursor: isSubmitting ? 'not-allowed' : 'pointer', marginBottom: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
              <Icons.Trash /> {isSubmitting ? '删除中...' : '删除此公有DDL'}
            </button>
          )}

          {/* Rating section (public DDL only) */}
          {ddl.is_public && (
            <div style={{ background: '#fff', borderRadius: '12px', padding: '16px', marginBottom: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <h3 style={{ fontSize: '16px', fontWeight: 600 }}>评分</h3>
                <button onClick={() => setDetailView('rating')}
                  style={{ border: 'none', background: '#FEF3C7', borderRadius: '8px', padding: '6px 12px', fontSize: '13px', color: '#92400E', fontWeight: 500, cursor: 'pointer' }}>
                  {ratingData?.my_rating !== null ? '修改评分' : '去评分'}
                </button>
              </div>
              {ratingData && ratingData.count > 0 ? (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px' }}>
                    <div style={{ fontSize: '36px', fontWeight: 700, color: '#F59E0B', lineHeight: 1 }}>{ratingData.avg}</div>
                    <div>
                      {renderStars(ratingData.avg, 16)}
                      <div style={{ fontSize: '12px', color: '#94A3B8', marginTop: '2px' }}>{ratingData.count} 人评分</div>
                    </div>
                  </div>
                  {/* Distribution bars */}
                  {[5, 4, 3, 2, 1].map(star => {
                    const count = ratingData.distribution?.[star.toString()] || 0;
                    const pct = ratingData.count > 0 ? (count / ratingData.count) * 100 : 0;
                    return (
                      <div key={star} className="rating-bar-container">
                        <span className="rating-bar-label">{star}星</span>
                        <div className="rating-bar"><div className="rating-bar-fill" style={{ width: `${pct}%` }} /></div>
                        <span className="rating-bar-count">{count}</span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div style={{ textAlign: 'center', padding: '16px', color: '#94A3B8', fontSize: '14px' }}>暂无评分，快来第一个评分吧</div>
              )}
            </div>
          )}

          {/* Comments section (public DDL only) */}
          {ddl.is_public && (
            <div style={{ background: '#fff', borderRadius: '12px', padding: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <h3 style={{ fontSize: '16px', fontWeight: 600 }}>讨论区</h3>
                <span style={{ fontSize: '12px', color: '#94A3B8' }}>{comments.length} 条评论</span>
              </div>
              {/* Comment list */}
              <div style={{ maxHeight: '300px', overflowY: 'auto', marginBottom: '12px' }}>
                {comments.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '20px', color: '#94A3B8', fontSize: '14px' }}>暂无评论</div>
                ) : (
                  comments.map(c => {
                    const isReply = !!c.parent_id;
                    return (
                      <div key={c.id} style={{
                        padding: '10px 0',
                        borderBottom: '1px solid #F1F5F9',
                        marginLeft: isReply ? '24px' : '0',
                        borderLeft: isReply ? '2px solid #E2E8F0' : 'none',
                        paddingLeft: isReply ? '12px' : '0',
                      }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: '13px', fontWeight: 600 }}>
                            {c.users?.name || '匿名'}
                            {isReply && c.reply_to_user && (
                              <span style={{ fontWeight: 400, color: '#94A3B8' }}>
                                <span style={{ color: '#F59E0B', margin: '0 2px' }}>回复</span>
                                {c.reply_to_user.name}
                              </span>
                            )}
                          </span>
                          <span style={{ fontSize: '11px', color: '#94A3B8' }}>{timeAgo(c.created_at)}</span>
                        </div>
                        <p style={{ fontSize: '14px', color: '#475569', marginTop: '4px', lineHeight: '1.5' }}>{c.content}</p>
                        <button onClick={() => setReplyTo({ id: c.id, name: c.users?.name || '匿名' })}
                          style={{ border: 'none', background: 'none', color: '#3B82F6', fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', marginTop: '4px', padding: 0 }}>
                          <Icons.Reply /> 回复
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
              {/* Comment input */}
              <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end' }}>
                <div style={{ flex: 1 }}>
                  {replyTo && (
                    <div style={{ fontSize: '12px', color: '#F59E0B', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 500 }}>
                      回复 <span style={{ color: '#1E1E2E', fontWeight: 600 }}>{replyTo.name}</span>
                      <button onClick={() => setReplyTo(null)} style={{ border: 'none', background: 'none', color: '#94A3B8', cursor: 'pointer', fontSize: '12px', marginLeft: '4px' }}>取消</button>
                    </div>
                  )}
                  <textarea value={newComment} onChange={e => setNewComment(e.target.value)}
                    placeholder={replyTo ? `回复 ${replyTo.name}...` : '写评论...'}
                    rows={2}
                    style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', fontSize: '14px', resize: 'none', outline: 'none' }} />
                </div>
                <button onClick={handlePostComment}
                  style={{ padding: '10px', borderRadius: '10px', border: 'none', background: '#F59E0B', color: '#fff', cursor: 'pointer', flexShrink: 0 }}>
                  <Icons.Send />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  // ==================== RATING MODAL ====================
  const renderRatingModal = () => {
    if (detailView !== 'rating' || !selectedDdl) return null;
    return (
      <>
        <div className="sheet-overlay" onClick={() => setDetailView('detail')} />
        <div className="sheet-content" style={{ padding: '24px 20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
            <h3 style={{ fontSize: '18px', fontWeight: 700 }}>评分</h3>
            <button onClick={() => setDetailView('detail')} style={{ border: 'none', background: 'none', cursor: 'pointer' }}><Icons.Close /></button>
          </div>

          {/* Big score display */}
          <div style={{ textAlign: 'center', marginBottom: '24px' }}>
            <div style={{ fontSize: '56px', fontWeight: 700, color: '#F59E0B', lineHeight: 1 }}>{myScore.toFixed(1)}</div>
            <div style={{ marginTop: '8px' }}>{renderStars(myScore, 24)}</div>
          </div>

          {/* Slider */}
          <div style={{ padding: '0 8px', marginBottom: '24px' }}>
            <input type="range" min="1.0" max="5.0" step="0.1" value={myScore}
              onChange={e => setMyScore(parseFloat(e.target.value))}
              className="score-slider" />
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '8px' }}>
              <span style={{ fontSize: '12px', color: '#EF4444' }}>1.0 很差</span>
              <span style={{ fontSize: '12px', color: '#F59E0B' }}>3.0 一般</span>
              <span style={{ fontSize: '12px', color: '#10B981' }}>5.0 极好</span>
            </div>
          </div>

          {/* Quick score buttons */}
          <div style={{ display: 'flex', gap: '8px', marginBottom: '24px', flexWrap: 'wrap' }}>
            {[1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0].map(s => (
              <button key={s} onClick={() => setMyScore(s)}
                style={{ padding: '8px 14px', borderRadius: '8px', border: Math.abs(myScore - s) < 0.05 ? '2px solid #F59E0B' : '1px solid #E2E8F0', background: Math.abs(myScore - s) < 0.05 ? '#FEF3C7' : '#fff', fontSize: '14px', fontWeight: 600, cursor: 'pointer', color: Math.abs(myScore - s) < 0.05 ? '#92400E' : '#475569' }}>
                {s.toFixed(1)}
              </button>
            ))}
          </div>

          {/* Submit */}
          <button onClick={() => { handleRate(selectedDdl!.id, myScore); setDetailView('detail'); }}
            style={{ width: '100%', padding: '14px', borderRadius: '12px', border: 'none', background: 'linear-gradient(135deg, #F59E0B, #D97706)', color: '#fff', fontSize: '16px', fontWeight: 600, cursor: 'pointer' }}>
            提交评分
          </button>
        </div>
      </>
    );
  };

  // ==================== CREATE DDL MODAL ====================
  const renderCreateDDL = () => {
    if (!showCreateDDL) return null;
    return (
      <>
        <div className="sheet-overlay" onClick={() => setShowCreateDDL(false)} style={{ background: 'rgba(0, 0, 0, 0.5)' }} />
        <div className="sheet-content" style={{ padding: '20px', background: '#FFFFFF', minHeight: '50vh' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <h3 style={{ fontSize: '18px', fontWeight: 700 }}>
              {createType === 'public' ? '发布公有DDL' : '新建私有DDL'}
            </h3>
            <button onClick={() => setShowCreateDDL(false)} style={{ border: 'none', background: 'none', cursor: 'pointer' }}><Icons.Close /></button>
          </div>

          <input type="text" placeholder="DDL标题 *" value={ddlForm.title}
            onChange={e => setDdlForm(p => ({ ...p, title: e.target.value }))}
            style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #E2E8F0', marginBottom: '10px', fontSize: '15px', outline: 'none' }} />

          <input type="text" placeholder="课程名称" value={ddlForm.course_name}
            onChange={e => setDdlForm(p => ({ ...p, course_name: e.target.value }))}
            style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #E2E8F0', marginBottom: '10px', fontSize: '15px', outline: 'none' }} />

          <textarea placeholder="描述（可选）" value={ddlForm.description}
            onChange={e => setDdlForm(p => ({ ...p, description: e.target.value }))}
            rows={3}
            style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #E2E8F0', marginBottom: '10px', fontSize: '15px', resize: 'none', outline: 'none' }} />

          <input type="datetime-local" value={ddlForm.deadline} min={getMinDeadline()}
            onChange={e => setDdlForm(p => ({ ...p, deadline: e.target.value }))}
            style={{ width: '100%', padding: '12px', borderRadius: '10px', border: ddlForm.deadline && !isDeadlineValid(ddlForm.deadline) ? '1px solid #EF4444' : '1px solid #E2E8F0', marginBottom: '2px', fontSize: '15px', outline: 'none' }} />
          {ddlForm.deadline && !isDeadlineValid(ddlForm.deadline) && (
            <div style={{ fontSize: '12px', color: '#EF4444', marginBottom: '10px' }}>截止时间必须晚于当前时间</div>
          )}
          {!ddlForm.deadline && (
            <div style={{ fontSize: '12px', color: '#94A3B8', marginBottom: '10px' }}>截止时间需晚于当前时间</div>
          )}

          {/* Priority */}
          <div style={{ marginBottom: '10px' }}>
            <div style={{ fontSize: '13px', color: '#64748B', marginBottom: '6px' }}>优先级</div>
            <div style={{ display: 'flex', gap: '8px' }}>
              {(['urgent', 'high', 'normal', 'low'] as const).map(p => {
                const tag = getPriorityTag(p);
                return (
                  <button key={p} onClick={() => setDdlForm(prev => ({ ...prev, priority: p }))}
                    className={`tag-chip ${tag.className}`}
                    style={{ padding: '6px 14px', cursor: 'pointer', border: ddlForm.priority === p ? '2px solid currentColor' : '1px solid transparent', fontWeight: 600 }}>
                    {tag.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Class selection for public DDL */}
          {createType === 'public' && (
            <div style={{ marginBottom: '10px' }}>
              <div style={{ fontSize: '13px', color: '#64748B', marginBottom: '6px' }}>发布到班级（可多选）*</div>
              {myClasses.length === 0 ? (
                <div style={{ background: '#FEF2F2', borderRadius: '8px', padding: '10px', fontSize: '13px', color: '#DC2626' }}>
                  您还没有创建班级，请先在设置中创建班级
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {myClasses.map(cls => {
                    const checked = ddlForm.class_ids.includes(cls.id);
                    return (
                      <label key={cls.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 12px', borderRadius: '10px', border: checked ? '2px solid #F59E0B' : '1px solid #E2E8F0', background: checked ? '#FFFBEB' : '#fff', cursor: 'pointer', transition: 'all 0.15s' }}>
                        <input type="checkbox" checked={checked} onChange={() => {
                          setDdlForm(p => ({
                            ...p,
                            class_ids: checked ? p.class_ids.filter((id: string) => id !== cls.id) : [...p.class_ids, cls.id]
                          }));
                        }} style={{ width: '18px', height: '18px', accentColor: '#F59E0B' }} />
                        <span style={{ fontSize: '15px', flex: 1 }}>{cls.name}</span>
                        <span style={{ fontSize: '12px', color: '#64748B' }}>{cls.invite_code}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Reminder settings - multiple reminders */}
          <div style={{ marginBottom: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <div style={{ fontSize: '13px', color: '#64748B' }}>提醒时间（可添加多个）</div>
              <button
                onClick={() => setDdlForm(p => ({
                  ...p,
                  reminder_times: [...p.reminder_times, { months: 0, weeks: 0, days: 1, hours: 0 }]
                }))}
                style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid #F59E0B', background: '#FEF3C7', color: '#92400E', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>
                + 添加提醒
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {ddlForm.reminder_times.map((rt, idx) => {
                const previewDate = ddlForm.deadline
                  ? new Date(new Date(ddlForm.deadline).getTime() - calcReminderTotalMs(rt))
                  : null;
                const isValid = !ddlForm.deadline || isReminderValid(ddlForm.deadline, rt);
                return (
                <div key={idx} style={{ background: '#F8FAFC', padding: '10px', borderRadius: '8px', border: !isValid ? '1px solid #EF4444' : '1px solid transparent' }}>
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                      <input type="number" min={0} value={rt.months}
                        onChange={e => { const newTimes = [...ddlForm.reminder_times]; newTimes[idx] = { ...newTimes[idx], months: Math.max(0, parseInt(e.target.value) || 0) }; setDdlForm(p => ({ ...p, reminder_times: newTimes })); }}
                        style={{ width: '48px', padding: '6px', borderRadius: '6px', border: '1px solid #E2E8F0', textAlign: 'center', fontSize: '14px', outline: 'none' }} />
                      <span style={{ fontSize: '13px', color: '#64748B' }}>月</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                      <input type="number" min={0} value={rt.weeks}
                        onChange={e => { const newTimes = [...ddlForm.reminder_times]; newTimes[idx] = { ...newTimes[idx], weeks: Math.max(0, parseInt(e.target.value) || 0) }; setDdlForm(p => ({ ...p, reminder_times: newTimes })); }}
                        style={{ width: '48px', padding: '6px', borderRadius: '6px', border: '1px solid #E2E8F0', textAlign: 'center', fontSize: '14px', outline: 'none' }} />
                      <span style={{ fontSize: '13px', color: '#64748B' }}>周</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                      <input type="number" min={0} value={rt.days}
                        onChange={e => { const newTimes = [...ddlForm.reminder_times]; newTimes[idx] = { ...newTimes[idx], days: Math.max(0, parseInt(e.target.value) || 0) }; setDdlForm(p => ({ ...p, reminder_times: newTimes })); }}
                        style={{ width: '48px', padding: '6px', borderRadius: '6px', border: '1px solid #E2E8F0', textAlign: 'center', fontSize: '14px', outline: 'none' }} />
                      <span style={{ fontSize: '13px', color: '#64748B' }}>天</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                      <input type="number" min={0} max={23} value={rt.hours}
                        onChange={e => { const newTimes = [...ddlForm.reminder_times]; newTimes[idx] = { ...newTimes[idx], hours: Math.min(23, Math.max(0, parseInt(e.target.value) || 0)) }; setDdlForm(p => ({ ...p, reminder_times: newTimes })); }}
                        style={{ width: '48px', padding: '6px', borderRadius: '6px', border: '1px solid #E2E8F0', textAlign: 'center', fontSize: '14px', outline: 'none' }} />
                      <span style={{ fontSize: '13px', color: '#64748B' }}>小时</span>
                    </div>
                    {ddlForm.reminder_times.length > 1 && (
                      <button type="button" onClick={() => setDdlForm(p => ({ ...p, reminder_times: p.reminder_times.filter((_, i) => i !== idx) }))}
                        style={{ border: 'none', background: 'none', color: '#EF4444', fontSize: '16px', cursor: 'pointer', padding: '4px 6px', lineHeight: 1 }}>✕</button>
                    )}
                  </div>
                  {previewDate && !isNaN(previewDate.getTime()) && (
                    <div style={{ fontSize: '12px', color: isValid ? '#10B981' : '#EF4444', fontWeight: 500, marginTop: '4px' }}>
                      {previewDate.getMonth() + 1}/{previewDate.getDate()} {previewDate.getHours().toString().padStart(2, '0')}:{previewDate.getMinutes().toString().padStart(2, '0')}提醒
                    </div>
                  )}
                  {!isValid && <div style={{ fontSize: '11px', color: '#EF4444', fontWeight: 500 }}>提醒时间须晚于现在</div>}
                </div>
                );
              })}
              {ddlForm.deadline && ddlForm.reminder_times.length > 1 && ddlForm.reminder_times.every(rt => isReminderValid(ddlForm.deadline, rt)) && !allRemindersValid(ddlForm.deadline, ddlForm.reminder_times) && (
                <div style={{ fontSize: '11px', color: '#EF4444', fontWeight: 500, marginTop: '4px' }}>提醒时间之间至少间隔1分钟</div>
              )}
            </div>
          </div>

          {createType === 'public' && (
            <div style={{ background: '#FEF3C7', borderRadius: '10px', padding: '12px', marginBottom: '16px', fontSize: '13px', color: '#92400E', lineHeight: '1.5' }}>
              发布后将自动推送给该班级的所有学生，学生将按提醒时间收到闹铃通知。学生可自定义提醒时间。
            </div>
          )}

          <button type="button" onClick={handleCreateDDL} disabled={isSubmitting || !ddlForm.title || !ddlForm.deadline || !isDeadlineValid(ddlForm.deadline) || !allRemindersValid(ddlForm.deadline, ddlForm.reminder_times) || (createType === 'public' && ddlForm.class_ids.length === 0)}
            style={{ width: '100%', padding: '14px', borderRadius: '12px', border: 'none', background: (isSubmitting || !ddlForm.title || !ddlForm.deadline || !isDeadlineValid(ddlForm.deadline) || !allRemindersValid(ddlForm.deadline, ddlForm.reminder_times) || (createType === 'public' && ddlForm.class_ids.length === 0)) ? '#CBD5E1' : 'linear-gradient(135deg, #F59E0B, #D97706)', color: '#fff', fontSize: '16px', fontWeight: 600, cursor: (isSubmitting || !ddlForm.title || !ddlForm.deadline || !isDeadlineValid(ddlForm.deadline) || !allRemindersValid(ddlForm.deadline, ddlForm.reminder_times) || (createType === 'public' && ddlForm.class_ids.length === 0)) ? 'not-allowed' : 'pointer' }}>
            {isSubmitting ? '创建中...' : (createType === 'public' ? '发布' : '创建')}
          </button>
        </div>
      </>
    );
  };

  // ==================== EDIT DDL MODAL ====================
  const renderEditDDL = () => {
    if (!showEditDDL) return null;
    return (
      <>
        <div className="sheet-overlay" onClick={() => setShowEditDDL(false)} />
        <div className="sheet-content" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <h3 style={{ fontSize: '18px', fontWeight: 700 }}>编辑私有DDL</h3>
            <button onClick={() => setShowEditDDL(false)} style={{ border: 'none', background: 'none', cursor: 'pointer' }}><Icons.Close /></button>
          </div>
          <input type="text" placeholder="标题" value={editForm.title}
            onChange={e => setEditForm(p => ({ ...p, title: e.target.value }))}
            style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #E2E8F0', marginBottom: '10px', fontSize: '15px', outline: 'none' }} />
          <input type="text" placeholder="课程名称" value={editForm.course_name}
            onChange={e => setEditForm(p => ({ ...p, course_name: e.target.value }))}
            style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #E2E8F0', marginBottom: '10px', fontSize: '15px', outline: 'none' }} />
          <textarea placeholder="描述" value={editForm.description}
            onChange={e => setEditForm(p => ({ ...p, description: e.target.value }))}
            rows={3}
            style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #E2E8F0', marginBottom: '10px', fontSize: '15px', resize: 'none', outline: 'none' }} />
          <input type="datetime-local" value={editForm.deadline} min={getMinDeadline()}
            onChange={e => setEditForm(p => ({ ...p, deadline: e.target.value }))}
            style={{ width: '100%', padding: '12px', borderRadius: '10px', border: editForm.deadline && !isDeadlineValid(editForm.deadline) ? '1px solid #EF4444' : '1px solid #E2E8F0', marginBottom: '2px', fontSize: '15px', outline: 'none' }} />
          {editForm.deadline && !isDeadlineValid(editForm.deadline) && (
            <div style={{ fontSize: '12px', color: '#EF4444', marginBottom: '10px' }}>截止时间必须晚于当前时间</div>
          )}
          <div style={{ marginBottom: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span style={{ fontSize: '14px', fontWeight: 600, color: '#1E1E2E' }}>提醒时间</span>
              <button
                type="button"
                onClick={() => setEditForm(p => ({
                  ...p,
                  reminder_times: [...p.reminder_times, { months: 0, weeks: 0, days: 1, hours: 0 }]
                }))}
                style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid #F59E0B', background: '#FEF3C7', color: '#92400E', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>
                + 添加提醒
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {editForm.reminder_times.map((rt, idx) => {
                const previewDate = editForm.deadline
                  ? new Date(new Date(editForm.deadline).getTime() - calcReminderTotalMs(rt))
                  : null;
                const isValid = !editForm.deadline || isReminderValid(editForm.deadline, rt);
                return (
                <div key={idx} style={{ background: '#F8FAFC', padding: '10px', borderRadius: '8px', border: !isValid ? '1px solid #EF4444' : '1px solid transparent' }}>
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                      <input type="number" min={0} value={rt.months}
                        onChange={e => { const newTimes = [...editForm.reminder_times]; newTimes[idx] = { ...newTimes[idx], months: Math.max(0, parseInt(e.target.value) || 0) }; setEditForm(p => ({ ...p, reminder_times: newTimes })); }}
                        style={{ width: '48px', padding: '6px', borderRadius: '6px', border: '1px solid #E2E8F0', textAlign: 'center', fontSize: '14px', outline: 'none' }} />
                      <span style={{ fontSize: '13px', color: '#64748B' }}>月</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                      <input type="number" min={0} value={rt.weeks}
                        onChange={e => { const newTimes = [...editForm.reminder_times]; newTimes[idx] = { ...newTimes[idx], weeks: Math.max(0, parseInt(e.target.value) || 0) }; setEditForm(p => ({ ...p, reminder_times: newTimes })); }}
                        style={{ width: '48px', padding: '6px', borderRadius: '6px', border: '1px solid #E2E8F0', textAlign: 'center', fontSize: '14px', outline: 'none' }} />
                      <span style={{ fontSize: '13px', color: '#64748B' }}>周</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                      <input type="number" min={0} value={rt.days}
                        onChange={e => { const newTimes = [...editForm.reminder_times]; newTimes[idx] = { ...newTimes[idx], days: Math.max(0, parseInt(e.target.value) || 0) }; setEditForm(p => ({ ...p, reminder_times: newTimes })); }}
                        style={{ width: '48px', padding: '6px', borderRadius: '6px', border: '1px solid #E2E8F0', textAlign: 'center', fontSize: '14px', outline: 'none' }} />
                      <span style={{ fontSize: '13px', color: '#64748B' }}>天</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                      <input type="number" min={0} max={23} value={rt.hours}
                        onChange={e => { const newTimes = [...editForm.reminder_times]; newTimes[idx] = { ...newTimes[idx], hours: Math.min(23, Math.max(0, parseInt(e.target.value) || 0)) }; setEditForm(p => ({ ...p, reminder_times: newTimes })); }}
                        style={{ width: '48px', padding: '6px', borderRadius: '6px', border: '1px solid #E2E8F0', textAlign: 'center', fontSize: '14px', outline: 'none' }} />
                      <span style={{ fontSize: '13px', color: '#64748B' }}>小时</span>
                    </div>
                    {editForm.reminder_times.length > 1 && (
                      <button type="button" onClick={() => setEditForm(p => ({ ...p, reminder_times: p.reminder_times.filter((_, i) => i !== idx) }))}
                        style={{ border: 'none', background: 'none', color: '#EF4444', fontSize: '16px', cursor: 'pointer', padding: '4px 6px', lineHeight: 1 }}>✕</button>
                    )}
                  </div>
                  {previewDate && !isNaN(previewDate.getTime()) && (
                    <div style={{ fontSize: '12px', color: isValid ? '#10B981' : '#EF4444', fontWeight: 500, marginTop: '4px' }}>
                      {previewDate.getMonth() + 1}/{previewDate.getDate()} {previewDate.getHours().toString().padStart(2, '0')}:{previewDate.getMinutes().toString().padStart(2, '0')}提醒
                    </div>
                  )}
                  {!isValid && <div style={{ fontSize: '11px', color: '#EF4444', fontWeight: 500, marginTop: '4px' }}>提醒时间须晚于现在</div>}
                </div>
                );
              })}
              {editForm.deadline && editForm.reminder_times.length > 1 && editForm.reminder_times.every(rt => isReminderValid(editForm.deadline, rt)) && !allRemindersValid(editForm.deadline, editForm.reminder_times) && (
                <div style={{ fontSize: '11px', color: '#EF4444', fontWeight: 500, marginTop: '4px' }}>提醒时间之间至少间隔1分钟</div>
              )}
            </div>
          </div>
          <button onClick={handleEditDDL}
            style={{ width: '100%', padding: '14px', borderRadius: '12px', border: 'none', background: 'linear-gradient(135deg, #F59E0B, #D97706)', color: '#fff', fontSize: '16px', fontWeight: 600, cursor: 'pointer' }}>
            保存
          </button>
        </div>
      </>
    );
  };

  // ==================== EDIT PUBLIC DDL MODAL (TEACHER ONLY) ====================
  const renderEditPublicDDL = () => {
    if (!showEditPublicDDL || !selectedDdl) return null;
    return (
      <>
        <div className="sheet-overlay" onClick={() => setShowEditPublicDDL(false)} />
        <div className="sheet-content" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <h3 style={{ fontSize: '18px', fontWeight: 700 }}>编辑公有DDL</h3>
            <button onClick={() => setShowEditPublicDDL(false)} style={{ border: 'none', background: 'none', cursor: 'pointer' }}><Icons.Close /></button>
          </div>
          <div style={{ marginBottom: '10px', padding: '10px', background: '#FEF3C7', borderRadius: '8px', fontSize: '12px', color: '#92400E' }}>
            提示：修改后所有学生的DDL信息将同步更新
          </div>
          <input type="text" placeholder="标题" value={editForm.title}
            onChange={e => setEditForm(p => ({ ...p, title: e.target.value }))}
            style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #E2E8F0', marginBottom: '10px', fontSize: '15px', outline: 'none' }} />
          <input type="text" placeholder="课程名称" value={editForm.course_name}
            onChange={e => setEditForm(p => ({ ...p, course_name: e.target.value }))}
            style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #E2E8F0', marginBottom: '10px', fontSize: '15px', outline: 'none' }} />
          <textarea placeholder="描述" value={editForm.description}
            onChange={e => setEditForm(p => ({ ...p, description: e.target.value }))}
            rows={3}
            style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #E2E8F0', marginBottom: '10px', fontSize: '15px', resize: 'none', outline: 'none' }} />
          {/* 截止时间 */}
          <div style={{ marginBottom: '10px' }}>
            <div style={{ fontSize: '14px', marginBottom: '6px', color: '#475569' }}>截止时间</div>
            <input type="datetime-local" value={editForm.deadline}
              min={getMinDeadline()}
              onChange={e => setEditForm(p => ({ ...p, deadline: e.target.value }))}
              style={{ width: '100%', padding: '12px', borderRadius: '10px', border: !isDeadlineValid(editForm.deadline) ? '2px solid #EF4444' : '1px solid #E2E8F0', fontSize: '15px', outline: 'none', background: '#fff' }} />
            {!isDeadlineValid(editForm.deadline) && (
              <div style={{ fontSize: '12px', color: '#EF4444', marginTop: '4px' }}>截止时间必须晚于当前时间</div>
            )}
          </div>
          {/* 优先级选择 */}
          <div style={{ marginBottom: '16px' }}>
            <div style={{ fontSize: '14px', marginBottom: '8px', color: '#475569' }}>优先级</div>
            <div style={{ display: 'flex', gap: '8px' }}>
              {['urgent', 'high', 'normal', 'low'].map(p => (
                <button key={p} onClick={() => setEditForm(prev => ({ ...prev, priority: p }))}
                  style={{ flex: 1, padding: '10px', borderRadius: '8px', border: editForm.priority === p ? 'none' : '1px solid #E2E8F0', background: editForm.priority === p ? (p === 'urgent' ? '#EF4444' : p === 'high' ? '#F59E0B' : p === 'normal' ? '#10B981' : '#64748B') : '#fff', color: editForm.priority === p ? '#fff' : '#475569', fontSize: '13px', cursor: 'pointer' }}>
                  {p === 'urgent' ? '紧急' : p === 'high' ? '高' : p === 'normal' ? '普通' : '低'}
                </button>
              ))}
            </div>
          </div>
          {/* 提醒时间编辑 */}
          <div style={{ marginBottom: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span style={{ fontSize: '14px', fontWeight: 600, color: '#1E1E2E' }}>提醒时间</span>
              <button
                type="button"
                onClick={() => setEditForm(p => ({
                  ...p,
                  reminder_times: [...p.reminder_times, { months: 0, weeks: 0, days: 1, hours: 0 }]
                }))}
                style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid #F59E0B', background: '#FEF3C7', color: '#92400E', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>
                + 添加提醒
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {editForm.reminder_times.map((rt, idx) => {
                const previewDate = editForm.deadline
                  ? new Date(new Date(editForm.deadline).getTime() - calcReminderTotalMs(rt))
                  : null;
                const isValid = !editForm.deadline || isReminderValid(editForm.deadline, rt);
                return (
                <div key={idx} style={{ background: '#F8FAFC', padding: '10px', borderRadius: '8px', border: !isValid ? '1px solid #EF4444' : '1px solid #E2E8F0' }}>
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                      <input type="number" min={0} value={rt.months}
                        onChange={e => { const newTimes = [...editForm.reminder_times]; newTimes[idx] = { ...newTimes[idx], months: Math.max(0, parseInt(e.target.value) || 0) }; setEditForm(p => ({ ...p, reminder_times: newTimes })); }}
                        style={{ width: '48px', padding: '6px', borderRadius: '6px', border: '1px solid #E2E8F0', textAlign: 'center', fontSize: '14px', outline: 'none' }} />
                      <span style={{ fontSize: '13px', color: '#64748B' }}>月</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                      <input type="number" min={0} value={rt.weeks}
                        onChange={e => { const newTimes = [...editForm.reminder_times]; newTimes[idx] = { ...newTimes[idx], weeks: Math.max(0, parseInt(e.target.value) || 0) }; setEditForm(p => ({ ...p, reminder_times: newTimes })); }}
                        style={{ width: '48px', padding: '6px', borderRadius: '6px', border: '1px solid #E2E8F0', textAlign: 'center', fontSize: '14px', outline: 'none' }} />
                      <span style={{ fontSize: '13px', color: '#64748B' }}>周</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                      <input type="number" min={0} value={rt.days}
                        onChange={e => { const newTimes = [...editForm.reminder_times]; newTimes[idx] = { ...newTimes[idx], days: Math.max(0, parseInt(e.target.value) || 0) }; setEditForm(p => ({ ...p, reminder_times: newTimes })); }}
                        style={{ width: '48px', padding: '6px', borderRadius: '6px', border: '1px solid #E2E8F0', textAlign: 'center', fontSize: '14px', outline: 'none' }} />
                      <span style={{ fontSize: '13px', color: '#64748B' }}>天</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                      <input type="number" min={0} max={23} value={rt.hours}
                        onChange={e => { const newTimes = [...editForm.reminder_times]; newTimes[idx] = { ...newTimes[idx], hours: Math.min(23, Math.max(0, parseInt(e.target.value) || 0)) }; setEditForm(p => ({ ...p, reminder_times: newTimes })); }}
                        style={{ width: '48px', padding: '6px', borderRadius: '6px', border: '1px solid #E2E8F0', textAlign: 'center', fontSize: '14px', outline: 'none' }} />
                      <span style={{ fontSize: '13px', color: '#64748B' }}>小时</span>
                    </div>
                    {editForm.reminder_times.length > 1 && (
                      <button type="button" onClick={() => setEditForm(p => ({ ...p, reminder_times: p.reminder_times.filter((_, i) => i !== idx) }))}
                        style={{ border: 'none', background: '#FEE2E2', color: '#DC2626', borderRadius: '6px', width: '28px', height: '28px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '16px' }}>
                        ×
                      </button>
                    )}
                  </div>
                  {previewDate && !isNaN(previewDate.getTime()) && (
                    <div style={{ fontSize: '12px', color: isValid ? '#10B981' : '#EF4444', fontWeight: 500, marginTop: '4px' }}>
                      {previewDate.getMonth() + 1}/{previewDate.getDate()} {previewDate.getHours().toString().padStart(2, '0')}:{previewDate.getMinutes().toString().padStart(2, '0')}提醒
                    </div>
                  )}
                  {!isValid && <div style={{ fontSize: '11px', color: '#EF4444', fontWeight: 500, marginTop: '4px' }}>提醒时间须晚于现在</div>}
                </div>
                );
              })}
              {editForm.deadline && editForm.reminder_times.length > 1 && editForm.reminder_times.every(rt => isReminderValid(editForm.deadline, rt)) && !allRemindersValid(editForm.deadline, editForm.reminder_times) && (
                <div style={{ fontSize: '11px', color: '#EF4444', fontWeight: 500, marginTop: '4px' }}>提醒时间之间至少间隔1分钟</div>
              )}
            </div>
          </div>
          <button onClick={handleEditPublicDDL}
            disabled={!isDeadlineValid(editForm.deadline)}
            style={{ width: '100%', padding: '14px', borderRadius: '12px', border: 'none', background: !isDeadlineValid(editForm.deadline) ? '#CBD5E1' : 'linear-gradient(135deg, #F59E0B, #D97706)', color: '#fff', fontSize: '16px', fontWeight: 600, cursor: !isDeadlineValid(editForm.deadline) ? 'not-allowed' : 'pointer' }}>
            保存并通知学生
          </button>
        </div>
      </>
    );
  };

  // ==================== LONG PRESS INDICATOR ====================
  const renderLongPress = () => {
    if (!longPressDdl) return null;
    return (
      <>
        <div className="long-press-indicator" onClick={() => setLongPressDdl(null)} />
        <div style={{ position: 'fixed', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', background: '#fff', borderRadius: '16px', padding: '24px', zIndex: 160, width: '280px', textAlign: 'center', boxShadow: '0 20px 60px rgba(0,0,0,0.2)' }}>
          <div style={{ fontSize: '16px', fontWeight: 600, marginBottom: '12px' }}>添加到"我的DDL"</div>
          <div style={{ fontSize: '14px', color: '#64748B', marginBottom: '16px', lineHeight: '1.5' }}>
            将 &ldquo;{longPressDdl.title}&rdquo; 加入你的DDL列表
          </div>
          <div style={{ display: 'flex', gap: '10px' }}>
            <button onClick={() => setLongPressDdl(null)}
              style={{ flex: 1, padding: '10px', borderRadius: '10px', border: '1px solid #E2E8F0', background: '#fff', fontSize: '14px', cursor: 'pointer' }}>
              取消
            </button>
            <button onClick={() => handleAddToMyDDL(longPressDdl)}
              style={{ flex: 1, padding: '10px', borderRadius: '10px', border: 'none', background: '#F59E0B', color: '#fff', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}>
              添加
            </button>
          </div>
        </div>
      </>
    );
  };

  // ==================== NOTIFICATIONS PANEL ====================
  const renderNotifications = () => {
    if (!showNotifications) return null;
    const unreadNotifications = notifications.filter(n => !n.is_read);
    const readNotifications = notifications.filter(n => n.is_read);
    
    return (
      <>
        <div className="sheet-overlay" onClick={() => setShowNotifications(false)} />
        <div className="sheet-content" style={{ padding: '20px', maxHeight: '70vh' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <h3 style={{ fontSize: '18px', fontWeight: 700 }}>通知中心</h3>
            <div style={{ display: 'flex', gap: '10px' }}>
              {unreadCount > 0 && (
                <button onClick={async () => { await api.markNotificationsRead(undefined, true); fetchUnreadCount(); }}
                  style={{ border: 'none', background: '#FEF3C7', borderRadius: '8px', padding: '6px 12px', fontSize: '12px', color: '#92400E', cursor: 'pointer' }}>
                  全部已读
                </button>
              )}
              <button onClick={() => setShowNotifications(false)} style={{ border: 'none', background: 'none', cursor: 'pointer' }}><Icons.Close /></button>
            </div>
          </div>
          
          {notifications.length === 0 && upcomingAlarms.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '32px', color: '#94A3B8', fontSize: '14px' }}>暂无通知</div>
          ) : (
            <>
              {/* Unread notifications (excluding future alarms) */}
              {unreadNotifications.length > 0 && (
                <div style={{ marginBottom: '16px' }}>
                  <div style={{ fontSize: '12px', color: '#EF4444', fontWeight: 600, marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#EF4444', animation: 'badgePulse 1.5s ease-in-out infinite' }}></span>
                    未读 ({unreadNotifications.length})
                  </div>
                  {unreadNotifications.map(n => (
                    <div key={n.id} 
                      style={{ 
                        padding: '14px', 
                        borderRadius: '12px', 
                        marginBottom: '8px', 
                        background: n.type === 'alarm' ? 'linear-gradient(135deg, #FEE2E2, #FECACA)' 
                          : n.type === 'new_ddl' ? 'linear-gradient(135deg, #DBEAFE, #BFDBFE)' 
                          : n.type === 'ddl_updated' ? 'linear-gradient(135deg, #E0E7FF, #C7D2FE)' 
                          : n.type === 'ddl_deleted' ? 'linear-gradient(135deg, #FEE2E2, #FECACA)' 
                          : '#FEF3C7',
                        borderLeft: `4px solid ${n.type === 'alarm' ? '#EF4444' : n.type === 'new_ddl' ? '#3B82F6' : n.type === 'ddl_updated' ? '#6366F1' : n.type === 'ddl_deleted' ? '#DC2626' : '#F59E0B'}`,
                      }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                        {n.type === 'alarm' && <span style={{ fontSize: '16px' }}>⏰</span>}
                        {n.type === 'new_ddl' && <span style={{ fontSize: '16px' }}>📢</span>}
                        {n.type === 'ddl_updated' && <span style={{ fontSize: '16px' }}>✏️</span>}
                        {n.type === 'ddl_deleted' && <span style={{ fontSize: '16px' }}>🗑️</span>}
                        {n.type === 'comment' && <span style={{ fontSize: '16px' }}>💬</span>}
                        {n.type === 'reminder' && <span style={{ fontSize: '16px' }}>🔔</span>}
                        <div style={{ flex: 1, fontSize: '14px', fontWeight: 600, color: '#1E1E2E' }}>{n.message}</div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div style={{ fontSize: '12px', color: n.ddls && isExpired(n.ddls.deadline) ? '#EF4444' : '#64748B', fontWeight: n.ddls && isExpired(n.ddls.deadline) ? 600 : 400 }}>
                          {n.ddls
                            ? getDDLCountdown(n.ddls.deadline, n.ddls.title)
                            : n.type === 'alarm' && n.trigger_at
                              ? `${formatReminderTime(n.trigger_at)}提醒`
                              : timeAgo(n.created_at)}
                        </div>
                        <button onClick={async () => { await api.markNotificationsRead(n.id); fetchUnreadCount(); }}
                          style={{ border: 'none', background: '#10B981', color: '#fff', borderRadius: '6px', padding: '4px 10px', fontSize: '12px', fontWeight: 500, cursor: 'pointer' }}>
                          确认已读
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Upcoming alarms (not yet triggered) */}
              {upcomingAlarms.length > 0 && (
                <div style={{ marginBottom: '16px' }}>
                  <div style={{ fontSize: '12px', color: '#F59E0B', fontWeight: 600, marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <span style={{ fontSize: '14px' }}>🔔</span>
                    即将提醒 ({upcomingAlarms.length})
                  </div>
                  {upcomingAlarms.sort((a, b) => (a.trigger_at || '').localeCompare(b.trigger_at || '')).map(n => (
                    <div key={n.id} style={{ 
                      padding: '14px', 
                      borderRadius: '12px', 
                      marginBottom: '8px', 
                      background: '#FFFBEB',
                      borderLeft: '4px solid #F59E0B',
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                        <span style={{ fontSize: '16px' }}>⏰</span>
                        <div style={{ fontSize: '14px', fontWeight: 600, color: '#1E1E2E' }}>{n.message}</div>
                      </div>
                      <div style={{ fontSize: '12px', color: '#92400E', fontWeight: 500 }}>
                        {n.trigger_at ? `${formatReminderTime(n.trigger_at)}提醒` : timeAgo(n.created_at)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              
              {/* Read notifications */}
              {readNotifications.length > 0 && (
                <div>
                  <div style={{ fontSize: '12px', color: '#94A3B8', marginBottom: '8px' }}>已读</div>
                  {readNotifications.map(n => (
                    <div key={n.id} style={{ padding: '12px', borderRadius: '10px', background: '#F8FAFC', marginBottom: '8px', opacity: 0.7 }}>
                      <div style={{ fontSize: '14px', fontWeight: 400, color: '#64748B' }}>{n.message}</div>
                      <div style={{ fontSize: '12px', color: n.ddls && isExpired(n.ddls.deadline) ? '#EF4444' : '#94A3B8', marginTop: '4px', fontWeight: n.ddls && isExpired(n.ddls.deadline) ? 600 : 400 }}>
                        {n.ddls
                          ? getDDLCountdown(n.ddls.deadline, n.ddls.title)
                          : timeAgo(n.created_at)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </>
    );
  };

  // ==================== TAB CONTENTS ====================
  const renderPublicDDL = () => (
    <div style={{ padding: '0 16px 16px' }}>
      {/* Search bar */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '12px', marginTop: '8px' }}>
        <div style={{ flex: 1, position: 'relative' }}>
          <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94A3B8' }}><Icons.Search /></span>
          <input type="text" placeholder="搜索DDL..." value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            style={{ width: '100%', padding: '10px 12px 10px 36px', borderRadius: '10px', border: '1px solid #E2E8F0', fontSize: '14px', outline: 'none' }} />
        </div>
        <div style={{ position: 'relative', flexShrink: 0 }}>
          <button 
            type="button"
            className="sort-btn"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setShowPublicSortMenu(!showPublicSortMenu);
            }} 
            style={{ padding: '10px 14px', borderRadius: '10px', border: '1px solid #E2E8F0', background: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: '#64748B', touchAction: 'manipulation' }}>
            <Icons.Filter />
            {publicSort === 'newest' ? '最新' : publicSort === 'deadline' ? '截止' : '优先级'}
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="6 9 12 15 18 9" /></svg>
          </button>
          {showPublicSortMenu && (
            <div style={{ position: 'absolute', right: 0, top: '100%', marginTop: '4px', background: '#fff', borderRadius: '10px', border: '1px solid #E2E8F0', boxShadow: '0 4px 12px rgba(0,0,0,0.12)', zIndex: 50, minWidth: '120px', overflow: 'hidden' }}>
              {[{ key: 'newest' as const, label: '最新优先' }, { key: 'deadline' as const, label: '截止时间' }, { key: 'priority' as const, label: '优先级' }].map(opt => (
                <button key={opt.key} type="button" onClick={() => { setPublicSort(opt.key); setShowPublicSortMenu(false); }}
                  style={{ width: '100%', padding: '10px 14px', border: 'none', background: publicSort === opt.key ? '#FFFBEB' : '#fff', color: publicSort === opt.key ? '#92400E' : '#374151', fontSize: '13px', cursor: 'pointer', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {publicSort === opt.key && <span style={{ color: '#F59E0B' }}>✓</span>}{opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Teacher: Publish public DDL button */}
      {user.role === 'teacher' && (
        <button 
          type="button"
          onClick={() => { 
            setCreateType('public'); 
            setShowCreateDDL(true);
          }}
          className="publish-btn"
          style={{ 
            width: '100%', 
            padding: '14px', 
            borderRadius: '12px', 
            border: '2px dashed #F59E0B', 
            background: '#FFFBEB', 
            color: '#92400E', 
            fontSize: '15px', 
            fontWeight: 600, 
            cursor: 'pointer', 
            marginBottom: '12px', 
            display: 'flex', 
            alignItems: 'center', 
            justifyContent: 'center', 
            gap: '8px',
            transition: 'all 0.2s ease',
            boxShadow: '0 2px 8px rgba(245, 158, 11, 0.15)'
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = '#FEF3C7';
            e.currentTarget.style.transform = 'scale(1.01)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = '#FFFBEB';
            e.currentTarget.style.transform = 'scale(1)';
          }}
        >
          <Icons.Plus /> 发布公有DDL
        </button>
      )}

      {/* DDL list */}
      {publicDdls.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '60px 20px', color: '#94A3B8' }}>
          <div style={{ fontSize: '40px', marginBottom: '12px' }}>&#x1F4DA;</div>
          <div style={{ fontSize: '15px' }}>暂无公有DDL</div>
          <div style={{ fontSize: '13px', marginTop: '4px' }}>{user.role === 'teacher' ? '点击上方按钮发布DDL' : '老师发布后将在此显示'}</div>
        </div>
      ) : (
        publicDdls.map(ddl => renderDDLCard(ddl, true))
      )}
    </div>
  );

  const renderMyDDL = () => (
    <div style={{ padding: '0 16px 16px' }}>
      {/* Search & Sort */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '12px', marginTop: '8px' }}>
        <div style={{ flex: 1, position: 'relative' }}>
          <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94A3B8' }}><Icons.Search /></span>
          <input type="text" placeholder="搜索我的DDL..." value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            style={{ width: '100%', padding: '10px 12px 10px 36px', borderRadius: '10px', border: '1px solid #E2E8F0', fontSize: '14px', outline: 'none' }} />
        </div>
        <div style={{ position: 'relative', flexShrink: 0 }}>
          <button 
            type="button"
            className="sort-btn"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setShowMySortMenu(!showMySortMenu);
            }} 
            style={{ padding: '10px 14px', borderRadius: '10px', border: '1px solid #E2E8F0', background: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: '#64748B', touchAction: 'manipulation' }}>
            <Icons.Filter />
            {mySort === 'newest' ? '最新' : mySort === 'deadline' ? '截止' : '优先级'}
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="6 9 12 15 18 9" /></svg>
          </button>
          {showMySortMenu && (
            <div style={{ position: 'absolute', right: 0, top: '100%', marginTop: '4px', background: '#fff', borderRadius: '10px', border: '1px solid #E2E8F0', boxShadow: '0 4px 12px rgba(0,0,0,0.12)', zIndex: 50, minWidth: '120px', overflow: 'hidden' }}>
              {[{ key: 'newest' as const, label: '最新优先' }, { key: 'deadline' as const, label: '截止时间' }, { key: 'priority' as const, label: '优先级' }].map(opt => (
                <button key={opt.key} type="button" onClick={() => { setMySort(opt.key); setShowMySortMenu(false); }}
                  style={{ width: '100%', padding: '10px 14px', border: 'none', background: mySort === opt.key ? '#FFFBEB' : '#fff', color: mySort === opt.key ? '#92400E' : '#374151', fontSize: '13px', cursor: 'pointer', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {mySort === opt.key && <span style={{ color: '#F59E0B' }}>✓</span>}{opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Quick add private DDL */}
      <button 
        type="button"
        onClick={() => { 
          setCreateType('private'); 
          setShowCreateDDL(true);
        }}
        className="create-btn"
        style={{ 
          width: '100%', 
          padding: '14px', 
          borderRadius: '12px', 
          border: '2px dashed #D97706', 
          background: '#FFFBEB', 
          color: '#92400E', 
          fontSize: '15px', 
          fontWeight: 600, 
          cursor: 'pointer', 
          marginBottom: '12px', 
          display: 'flex', 
          alignItems: 'center', 
          justifyContent: 'center', 
          gap: '8px',
          transition: 'all 0.2s ease',
          boxShadow: '0 2px 8px rgba(217, 119, 6, 0.15)'
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = '#FEF3C7';
          e.currentTarget.style.transform = 'scale(1.01)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = '#FFFBEB';
          e.currentTarget.style.transform = 'scale(1)';
        }}
      >
        <Icons.Plus /> 新建私有DDL
      </button>

      {myDdls.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '60px 20px', color: '#94A3B8' }}>
          <div style={{ fontSize: '40px', marginBottom: '12px' }}>&#x1F4CB;</div>
          <div style={{ fontSize: '15px' }}>暂无DDL</div>
          <div style={{ fontSize: '13px', marginTop: '4px' }}>点击上方按钮新建，或长按公有DDL添加</div>
        </div>
      ) : (
        myDdls.map(ddl => renderDDLCard(ddl, false))
      )}
    </div>
  );

  const renderAIChat = () => {
    // 角色感知的快捷按钮
    const quickActions = user?.role === 'teacher' ? [
      { label: '发布公有DDL', prompt: '帮我发布一个公有DDL' },
      { label: '查看班级DDL', prompt: '查看我班级的DDL' },
      { label: '近期截止', prompt: '哪些DDL即将截止？' },
      { label: '删除DDL', prompt: '帮我删除一个DDL' },
      { label: '修改DDL', prompt: '帮我修改一个DDL' },
    ] : [
      { label: '添加私有DDL', prompt: '帮我添加一个私有DDL' },
      { label: '订阅公有DDL', prompt: '帮我订阅一个公有DDL' },
      { label: '我的DDL', prompt: '查看我的所有DDL' },
      { label: '近期截止', prompt: '哪些DDL即将截止？' },
      { label: '取消订阅', prompt: '帮我取消订阅一个DDL' },
    ];

    return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* AI Header */}
      <div style={{ padding: '16px', borderBottom: '1px solid #E2E8F0', background: '#fff' }}>
        <h3 style={{ fontSize: '17px', fontWeight: 700 }}>AI 助我</h3>
        <p style={{ fontSize: '12px', color: '#94A3B8', marginTop: '2px' }}>
          {user?.role === 'teacher' ? '发布、修改、删除DDL，管理班级事务' : '添加、订阅、管理你的DDL，规划日程'}
        </p>
      </div>

      {/* Chat messages */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '16px' }}>
        {chatMessages.length === 0 && (
          <div style={{ textAlign: 'center', padding: '40px 20px' }}>
            <div style={{ width: '60px', height: '60px', borderRadius: '50%', background: 'linear-gradient(135deg, #F59E0B, #D97706)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px', fontSize: '24px' }}>&#x1F916;</div>
            <div style={{ fontSize: '15px', fontWeight: 600, marginBottom: '8px' }}>你好！我是DDL助手</div>
            <div style={{ fontSize: '13px', color: '#94A3B8', lineHeight: '1.6' }}>
              {user?.role === 'teacher' 
                ? <>我可以帮你发布、修改、删除DDL<br />管理班级事务，查看DDL状态</>
                : <>我可以帮你添加、订阅DDL<br />规划日程，提醒截止时间</>
              }
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'center', marginTop: '12px' }}>
              {quickActions.slice(0, 3).map(q => (
                <button key={q.label} onClick={() => { setChatInput(q.prompt); }}
                  style={{ padding: '8px 14px', borderRadius: '20px', border: '1px solid #E2E8F0', background: '#fff', fontSize: '13px', color: '#475569', cursor: 'pointer' }}>
                  {q.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {chatMessages.map((msg, i) => (
          <div key={i} style={{ display: 'flex', justifyContent: msg.role === 'user' ? 'flex-end' : 'flex-start', marginBottom: '12px' }}>
            <div style={{ maxWidth: '85%', position: 'relative' }}>
              <div className={`chat-bubble ${msg.role}`}>
                {msg.content || '...'}
              </div>
              {/* 操作结果指示器 */}
              {msg.action && msg.role === 'assistant' && (
                <div style={{ 
                  marginTop: '4px', 
                  padding: '4px 10px', 
                  borderRadius: '12px', 
                  fontSize: '11px', 
                  fontWeight: 500,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  background: msg.actionSuccess ? '#ECFDF5' : '#FEF2F2',
                  color: msg.actionSuccess ? '#059669' : '#DC2626',
                }}>
                  <span>{msg.actionSuccess ? '✓' : '✗'}</span>
                  <span>{msg.actionSuccess ? '操作成功' : '操作失败'}</span>
                </div>
              )}
            </div>
          </div>
        ))}
        <div ref={chatEndRef} />
      </div>

      {/* Quick action chips */}
      <div style={{ padding: '6px 16px', display: 'flex', gap: '6px', overflowX: 'auto', background: '#FAFAFA', borderTop: '1px solid #F1F5F9' }}>
        {quickActions.map(q => (
          <button key={q.label} onClick={() => { setChatInput(q.prompt); }}
            style={{ 
              padding: '6px 12px', 
              borderRadius: '16px', 
              border: '1px solid #E2E8F0', 
              background: '#fff', 
              fontSize: '12px', 
              color: '#64748B', 
              cursor: 'pointer', 
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}>
            {q.label}
          </button>
        ))}
      </div>

      {/* Chat input */}
      <div style={{ padding: '12px 16px', borderTop: '1px solid #E2E8F0', background: '#fff', display: 'flex', gap: '8px' }}>
        <input type="text" placeholder={user?.role === 'teacher' ? '发布DDL、管理班级...' : '添加DDL、查看日程...'} value={chatInput}
          onChange={e => setChatInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') handleAIChat(); }}
          style={{ flex: 1, padding: '10px 14px', borderRadius: '20px', border: '1px solid #E2E8F0', fontSize: '14px', outline: 'none' }} />
        <button onClick={handleAIChat} disabled={isStreaming || !chatInput.trim()}
          style={{ width: '40px', height: '40px', borderRadius: '50%', border: 'none', background: (isStreaming || !chatInput.trim()) ? '#CBD5E1' : '#F59E0B', color: '#fff', cursor: (isStreaming || !chatInput.trim()) ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <Icons.Send />
        </button>
      </div>
    </div>
    );
  };

  const renderSettings = () => (
    <div style={{ padding: '16px' }}>
      {/* User info */}
      <div style={{ background: '#fff', borderRadius: '12px', padding: '20px', marginBottom: '12px', textAlign: 'center' }}>
        <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: user.role === 'teacher' ? '#FEF3C7' : '#DBEAFE', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 12px', fontSize: '24px', fontWeight: 700, color: user.role === 'teacher' ? '#92400E' : '#1E40AF' }}>
          {user.name.charAt(0)}
        </div>
        <div style={{ fontSize: '18px', fontWeight: 600 }}>{user.name}</div>
        <div style={{ fontSize: '13px', color: '#94A3B8', marginTop: '4px' }}>{user.email}</div>
        <span className={`tag-chip ${user.role === 'teacher' ? 'tag-high' : 'tag-normal'}`} style={{ marginTop: '8px' }}>
          {user.role === 'teacher' ? '老师' : '学生'}
        </span>
        {user.teacher_code && (
          <div style={{ marginTop: '12px', background: '#FEF3C7', borderRadius: '8px', padding: '10px 16px', display: 'inline-block' }}>
            <div style={{ fontSize: '11px', color: '#92400E', marginBottom: '2px' }}>我的老师编号</div>
            <div style={{ fontSize: '22px', fontWeight: 700, color: '#92400E', letterSpacing: '3px', fontFamily: 'monospace' }}>{user.teacher_code}</div>
            <div style={{ fontSize: '11px', color: '#B45309', marginTop: '2px' }}>分享给学生即可加入班级</div>
          </div>
        )}
      </div>

      {/* Class Management */}
      <div style={{ background: '#fff', borderRadius: '12px', padding: '16px', marginBottom: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <h4 style={{ fontSize: '15px', fontWeight: 600 }}>
            {user.role === 'teacher' ? '我的班级' : '已加入班级'}
          </h4>
          {user.role === 'teacher' && (
            <button onClick={() => setShowClassPanel(true)}
              style={{ border: '1px solid #F59E0B', background: '#FEF3C7', borderRadius: '6px', padding: '4px 10px', fontSize: '12px', fontWeight: 600, color: '#92400E', cursor: 'pointer' }}>
              + 新建班级
            </button>
          )}
        </div>

        {user.role === 'student' && (
          <div style={{ marginBottom: '12px' }}>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input type="text" placeholder="输入老师编号搜索" value={searchCode}
                onChange={e => setSearchCode(e.target.value.toUpperCase())}
                style={{ flex: 1, padding: '10px', borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '14px', outline: 'none' }}
                maxLength={8} />
              <button onClick={async () => {
                if (!searchCode.trim()) return;
                const data = await api.searchTeacher(searchCode.trim());
                if (data.teacher) {
                  setSearchResult(data);
                } else {
                  alert(data.error || '未找到该老师');
                  setSearchResult(null);
                }
              }} style={{ padding: '10px 14px', borderRadius: '8px', border: 'none', background: '#F59E0B', color: '#fff', fontSize: '13px', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                搜索
              </button>
            </div>
            {searchResult && (
              <div style={{ marginTop: '10px', background: '#F0FDF4', borderRadius: '8px', padding: '12px' }}>
                <div style={{ fontSize: '14px', fontWeight: 600, color: '#166534' }}>找到老师: {searchResult.teacher.name}</div>
                <div style={{ fontSize: '12px', color: '#64748B', margin: '4px 0 8px' }}>编号: {searchResult.teacher.teacher_code}</div>
                {searchResult.classes.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {searchResult.classes.map((cls: ClassItem) => {
                      const alreadyJoined = myClasses.some(mc => mc.id === cls.id);
                      return (
                        <div key={cls.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#fff', borderRadius: '6px', padding: '8px 10px' }}>
                          <div>
                            <div style={{ fontSize: '13px', fontWeight: 600 }}>{cls.name}</div>
                          </div>
                          <button
                            disabled={alreadyJoined}
                            onClick={() => {
                              if (alreadyJoined) return;
                              setJoiningClass({ id: cls.id, name: cls.name });
                              setJoinInviteCode('');
                              setJoinError('');
                            }}
                            style={{ padding: '4px 12px', borderRadius: '6px', border: 'none', background: alreadyJoined ? '#E2E8F0' : '#10B981', color: alreadyJoined ? '#94A3B8' : '#fff', fontSize: '12px', fontWeight: 600, cursor: alreadyJoined ? 'not-allowed' : 'pointer' }}>
                            {alreadyJoined ? '已加入' : '加入'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div style={{ fontSize: '13px', color: '#64748B' }}>该老师暂未创建班级</div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Class list */}
        {myClasses.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '16px', color: '#94A3B8', fontSize: '13px' }}>
            {user.role === 'teacher' ? '暂未创建班级，点击上方按钮新建' : '暂未加入任何班级，搜索老师编号加入'}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {myClasses.map(cls => (
              <div key={cls.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#F8FAFC', borderRadius: '8px', padding: '10px 12px' }}>
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 600 }}>{cls.name}</div>
                  <div style={{ fontSize: '12px', color: '#94A3B8' }}>
                    邀请码: <span style={{ fontFamily: 'monospace', fontWeight: 600, color: '#64748B' }}>{cls.invite_code}</span>
                    {cls.member_count !== undefined && ` | ${cls.member_count}人`}
                    {cls.users && ` | 老师: ${cls.users.name}`}
                  </div>
                </div>
                <button onClick={async () => {
                  if (!confirm(`确定${user.role === 'teacher' ? '删除' : '退出'}班级"${cls.name}"？`)) return;
                  await api.leaveClass(cls.id);
                  fetchMyClasses();
                  if (user.role === 'student') {
                    fetchPublicDdls();
                    fetchMyDdls();
                  }
                }} style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid #FCA5A5', background: '#FEF2F2', color: '#DC2626', fontSize: '12px', cursor: 'pointer' }}>
                  {user.role === 'teacher' ? '删除' : '退出'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Alarm & Push Notification settings */}
      <div style={{ background: '#fff', borderRadius: '12px', padding: '16px', marginBottom: '12px' }}>
        <h4 style={{ fontSize: '15px', fontWeight: 600, marginBottom: '12px' }}>提醒通知</h4>
        
        {/* PWA安装提示 */}
        {showInstallBanner && (
          <div style={{ padding: '12px', background: '#FFF7ED', borderRadius: '10px', marginBottom: '10px', border: '1px solid #F59E0B' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 600 }}>添加DDL到手机桌面</div>
                <div style={{ fontSize: '12px', color: '#64748B', marginTop: '2px' }}>像App一样使用，关闭浏览器也有更可靠的提醒</div>
              </div>
              <button onClick={() => setShowInstallDialog(true)}
                style={{ padding: '6px 14px', borderRadius: '8px', border: 'none', background: '#F59E0B', color: '#fff', fontSize: '13px', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                添加到桌面
              </button>
            </div>
          </div>
        )}

        {/* Web Push 通知 */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px', background: '#F8FAFC', borderRadius: '10px', marginBottom: '10px' }}>
          <div>
            <div style={{ fontSize: '14px', fontWeight: 600 }}>切换标签页也能收到提醒</div>
            <div style={{ fontSize: '12px', color: '#64748B', marginTop: '2px' }}>
              {pushStatus === 'unsupported' ? '当前浏览器不支持通知功能' :
               pushStatus === 'granted' ? '已开启，切换标签页后也能收到DDL提醒' :
               pushStatus === 'denied' ? '通知权限已被拒绝，请在浏览器设置中手动开启' :
               '开启后，切换到其他标签页也能收到到期提醒'}
            </div>
          </div>
          {pushStatus === 'unsupported' ? null : pushStatus === 'granted' ? (
            <span style={{ color: '#10B981', fontSize: '13px', fontWeight: 600, whiteSpace: 'nowrap' }}>已开启</span>
          ) : pushStatus === 'denied' ? (
            <span style={{ color: '#EF4444', fontSize: '12px', fontWeight: 500, whiteSpace: 'nowrap' }}>被拒绝</span>
          ) : (
            <button onClick={enablePushNotification}
              style={{ padding: '6px 14px', borderRadius: '8px', border: 'none', background: '#F59E0B', color: '#fff', fontSize: '13px', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>
              开启
            </button>
          )}
        </div>
        {pushStatus === 'denied' && (
          <div style={{ fontSize: '12px', color: '#EF4444', background: '#FEF2F2', borderRadius: '8px', padding: '10px', lineHeight: 1.5 }}>
            通知权限被浏览器拒绝了。请点击地址栏左侧的锁/信息图标 → 找到"通知" → 改为"允许"，然后刷新页面。
          </div>
        )}
        {pushStatus === 'unsupported' && (
          <div style={{ fontSize: '12px', color: '#F59E0B', background: '#FFFBEB', borderRadius: '8px', padding: '10px', lineHeight: 1.5 }}>
            当前浏览器不支持推送通知。请使用 Chrome / Safari / Edge 等标准浏览器访问本应用，即可开启关闭网页后的提醒功能。
          </div>
        )}
        
        <div style={{ fontSize: '12px', color: '#94A3B8', lineHeight: '1.6', marginTop: '8px' }}>
          <div style={{ marginBottom: '4px' }}>DDL到期前将自动触发闹铃提醒。开启通知后，即使切换到其他标签页，浏览器也会弹出系统提醒。</div>
          <div style={{ background: '#FFFBEB', borderRadius: '8px', padding: '8px 10px', marginTop: '6px', border: '1px solid #FDE68A' }}>
            <div style={{ color: '#92400E', fontWeight: 500, marginBottom: '2px' }}>关于关闭浏览器后的提醒</div>
            <div style={{ color: '#B45309' }}>
              {typeof window !== 'undefined' && /Firefox/i.test(navigator.userAgent)
                ? 'Firefox浏览器支持离线推送，关闭后也能收到提醒。'
                : '受网络环境限制，Chrome/Edge关闭后无法接收推送。建议将DDL添加到手机桌面（安装App），可获得更可靠的提醒。重新打开页面时，会自动检查错过的提醒。'}
            </div>
          </div>
        </div>
      </div>

      {/* About */}
      <div style={{ background: '#fff', borderRadius: '12px', padding: '16px', marginBottom: '12px' }}>
        <h4 style={{ fontSize: '15px', fontWeight: 600, marginBottom: '8px' }}>关于</h4>
        <div style={{ fontSize: '13px', color: '#64748B', lineHeight: '1.6' }}>
          DDL - 截止日期管理工具<br />
          嵌入企业微信使用，帮助大学生规划各种DDL<br />
          减轻老师多次发布任务提醒的压力
        </div>
      </div>

      {/* Delete Account */}
      <button onClick={() => setShowDeleteConfirm(true)}
        style={{ width: '100%', padding: '14px', borderRadius: '12px', border: '1px solid #FECACA', background: '#FFF1F2', color: '#BE123C', fontSize: '15px', fontWeight: 600, cursor: 'pointer' }}>
        注销账号
      </button>

      {/* Delete Account Confirm Modal */}
      {showDeleteConfirm && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '20px' }}>
          <div style={{ background: '#fff', borderRadius: '16px', padding: '24px', width: '100%', maxWidth: '340px' }}>
            <div style={{ fontSize: '17px', fontWeight: 700, color: '#1E1E2E', marginBottom: '12px' }}>确认注销账号</div>
            <div style={{ fontSize: '13px', color: '#64748B', marginBottom: '16px', lineHeight: 1.6 }}>
              此操作不可恢复，所有数据将被永久删除，包括：<br />
              - 你创建的所有DDL<br />
              - 你的评论和评分<br />
              - 你的班级成员关系和订阅<br />
              - 你的通知记录
            </div>
            <div style={{ marginBottom: '16px' }}>
              <label style={{ fontSize: '13px', color: '#64748B', marginBottom: '6px', display: 'block' }}>请输入密码确认</label>
              <input type="password" value={deletePassword} onChange={e => setDeletePassword(e.target.value)}
                placeholder="输入当前密码" style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '14px', outline: 'none', boxSizing: 'border-box' }} />
            </div>
            <div style={{ display: 'flex', gap: '10px' }}>
              <button onClick={() => { setShowDeleteConfirm(false); setDeletePassword(''); }}
                style={{ flex: 1, padding: '10px', borderRadius: '8px', border: '1px solid #E2E8F0', background: '#fff', fontSize: '14px', fontWeight: 600, color: '#64748B', cursor: 'pointer' }}>
                取消
              </button>
              <button onClick={handleDeleteAccount} disabled={!deletePassword}
                style={{ flex: 1, padding: '10px', borderRadius: '8px', border: 'none', background: deletePassword ? '#DC2626' : '#FCA5A5', fontSize: '14px', fontWeight: 600, color: '#fff', cursor: deletePassword ? 'pointer' : 'not-allowed' }}>
                确认注销
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Logout */}
      <button onClick={handleLogout}
        style={{ width: '100%', padding: '14px', borderRadius: '12px', border: '1px solid #FCA5A5', background: '#FEF2F2', color: '#DC2626', fontSize: '15px', fontWeight: 600, cursor: 'pointer' }}>
        退出登录
      </button>

      {/* Create Class Panel */}
      {showClassPanel && (
        <>
          <div className="sheet-overlay" onClick={() => setShowClassPanel(false)} />
          <div className="sheet-content" style={{ padding: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ fontSize: '18px', fontWeight: 700 }}>新建班级</h3>
              <button onClick={() => setShowClassPanel(false)} style={{ border: 'none', background: 'none', cursor: 'pointer' }}><Icons.Close /></button>
            </div>
            <div style={{ fontSize: '13px', color: '#64748B', marginBottom: '12px', lineHeight: '1.5' }}>
              创建班级后，学生可以通过您的老师编号搜索并加入。加入后可接收您发布的公有DDL。
            </div>
            <input type="text" placeholder="班级名称（如：高数1班）" value={createClassName}
              onChange={e => setCreateClassName(e.target.value)}
              style={{ width: '100%', padding: '12px', borderRadius: '10px', border: '1px solid #E2E8F0', marginBottom: '16px', fontSize: '15px', outline: 'none' }} />
            <button onClick={async () => {
              if (!createClassName.trim()) return;
              const data = await api.createClass(createClassName.trim());
              if (data.class) {
                alert(`班级"${data.class.name}"创建成功！邀请码: ${data.class.invite_code}`);
                setCreateClassName('');
                setShowClassPanel(false);
                fetchMyClasses();
              } else {
                alert(data.error || '创建失败');
              }
            }} disabled={!createClassName.trim()}
              style={{ width: '100%', padding: '14px', borderRadius: '12px', border: 'none', background: !createClassName.trim() ? '#CBD5E1' : '#F59E0B', color: '#fff', fontSize: '16px', fontWeight: 600, cursor: !createClassName.trim() ? 'not-allowed' : 'pointer' }}>
              创建班级
            </button>
          </div>
        </>
      )}

      {/* Join class with invite code dialog */}
      {joiningClass && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 100, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}
          onClick={() => { setJoiningClass(null); setJoinInviteCode(''); setJoinError(''); }}>
          <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: '480px', background: '#fff', borderRadius: '20px 20px 0 0', paddingTop: '24px', paddingLeft: '20px', paddingRight: '20px', paddingBottom: '40px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <span style={{ fontSize: '18px', fontWeight: 700 }}>加入「{joiningClass.name}」</span>
              <button onClick={() => { setJoiningClass(null); setJoinInviteCode(''); setJoinError(''); }}
                style={{ border: 'none', background: 'none', fontSize: '24px', color: '#94A3B8', cursor: 'pointer', lineHeight: 1 }}>×</button>
            </div>
            <div style={{ fontSize: '13px', color: '#64748B', marginBottom: '12px' }}>请输入老师提供的邀请码加入班级</div>
            <input type="text" placeholder="输入邀请码" value={joinInviteCode}
              onChange={e => { setJoinInviteCode(e.target.value.toUpperCase()); setJoinError(''); }}
              maxLength={8}
              style={{ width: '100%', padding: '14px', borderRadius: '12px', border: '1px solid #E2E8F0', fontSize: '16px', letterSpacing: '2px', textAlign: 'center', fontWeight: 600, outline: 'none', boxSizing: 'border-box' }} />
            {joinError && <div style={{ color: '#EF4444', fontSize: '12px', marginTop: '8px', textAlign: 'center' }}>{joinError}</div>}
            <button onClick={async () => {
              if (!joinInviteCode.trim()) { setJoinError('请输入邀请码'); return; }
              const data = await api.joinClass(joiningClass.id, joinInviteCode.trim());
              if (data.membership) {
                setJoiningClass(null);
                setJoinInviteCode('');
                setJoinError('');
                fetchMyClasses();
              } else {
                setJoinError(data.error || '加入失败');
              }
            }} disabled={!joinInviteCode.trim()}
              style={{ width: '100%', padding: '14px', borderRadius: '12px', border: 'none', background: !joinInviteCode.trim() ? '#CBD5E1' : '#10B981', color: '#fff', fontSize: '16px', fontWeight: 600, cursor: !joinInviteCode.trim() ? 'not-allowed' : 'pointer', marginTop: '16px' }}>
              确认加入
            </button>
          </div>
        </div>
      )}
    </div>
  );

  // ==================== MAIN RENDER ====================
  return (
    <div className="app-container" onClick={() => { setShowPublicSortMenu(false); setShowMySortMenu(false); }}>
      {/* Header */}
      <div style={{ padding: '12px 16px', background: '#fff', borderBottom: '1px solid #E2E8F0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0, zIndex: 50 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: 'linear-gradient(135deg, #F59E0B, #D97706)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '16px', fontWeight: 700, color: '#fff' }}>D</div>
          <span style={{ fontSize: '18px', fontWeight: 700 }}>DDL</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button onClick={() => setShowNotifications(true)} style={{ border: 'none', background: 'none', cursor: 'pointer', position: 'relative', color: '#64748B' }} className={unreadCount > 0 ? 'notification-bell-pulse' : ''}>
            <Icons.Bell />
            {unreadCount > 0 && <span style={{ position: 'absolute', top: '-4px', right: '-6px', minWidth: '16px', height: '16px', borderRadius: '8px', background: '#EF4444', color: '#fff', fontSize: '10px', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 4px', animation: 'badgePulse 1.5s ease-in-out infinite' }}>{unreadCount > 99 ? '99+' : unreadCount}</span>}
          </button>
        </div>
      </div>

      {/* Unread notification banner */}
      {unreadCount > 0 && !showNotifications && !bannerDismissed && (() => {
        const firstUnread = notifications.filter(n => !n.is_read)[0];
        const ddlInfo = firstUnread?.ddls;
        const countdownText = firstUnread?.type === 'ddl_deleted' 
          ? firstUnread.message 
          : (ddlInfo ? getDDLCountdown(ddlInfo.deadline, ddlInfo.title) : `${unreadCount} 条未读通知`);
        return (
          <div className={`notification-banner ${firstUnread?.type === 'alarm' ? 'alarm' : firstUnread?.type === 'new_ddl' ? 'new_ddl' : firstUnread?.type === 'ddl_updated' ? 'ddl_updated' : firstUnread?.type === 'ddl_deleted' ? 'ddl_deleted' : ''}`}
            onClick={() => setShowNotifications(true)}>
            <Icons.Bell />
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '14px', fontWeight: 600, color: '#1E1E2E' }}>
                {countdownText}
              </div>
              <div style={{ fontSize: '12px', color: '#64748B' }}>
                {firstUnread?.message}
              </div>
            </div>
            <span style={{ fontSize: '12px', color: '#92400E', fontWeight: 600, cursor: 'pointer' }} onClick={(e) => { e.stopPropagation(); setShowNotifications(true); }}>查看</span>
            <span style={{ fontSize: '16px', color: '#92400E', fontWeight: 600, cursor: 'pointer', marginLeft: '8px' }} onClick={(e) => { e.stopPropagation(); setBannerDismissed(true); }}>✕</span>
          </div>
        );
      })()}

      {/* Tab content */}
      <div className="content-area">
        {activeTab === 'public' && renderPublicDDL()}
        {activeTab === 'my' && renderMyDDL()}
        {activeTab === 'ai' && renderAIChat()}
        {activeTab === 'settings' && renderSettings()}
      </div>

      {/* Bottom tab bar */}
      <div className="tab-bar">
        <div className={`tab-item ${activeTab === 'public' ? 'active' : ''}`} onClick={() => { setActiveTab('public'); setSearchQuery(''); }}>
          <Icons.PublicDDL />
          <span>公有DDL</span>
        </div>
        <div className={`tab-item ${activeTab === 'my' ? 'active' : ''}`} onClick={() => { setActiveTab('my'); setSearchQuery(''); }}>
          <Icons.MyDDL />
          <span>我的DDL</span>
        </div>
        <div className={`tab-item ${activeTab === 'ai' ? 'active' : ''}`} onClick={() => setActiveTab('ai')}>
          <Icons.AI />
          <span>AI助我</span>
        </div>
        <div className={`tab-item ${activeTab === 'settings' ? 'active' : ''}`} onClick={() => setActiveTab('settings')}>
          <Icons.Settings />
          <span>设置</span>
        </div>
      </div>

      {/* Modals and overlays */}
      {alarmOverlay}
      
      {/* 错过的闹铃提示横幅 */}
      {missedAlarms.length > 0 && !activeAlarm && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, zIndex: 9998, padding: '8px 12px' }}>
          <div style={{ background: '#FEF3C7', borderRadius: '12px', padding: '14px 16px', border: '1px solid #F59E0B', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '15px', fontWeight: 600, color: '#92400E', marginBottom: '4px' }}>
                  你有 {missedAlarms.length} 个DDL提醒被错过
                </div>
                <div style={{ fontSize: '12px', color: '#B45309', lineHeight: 1.5 }}>
                  {missedAlarms.slice(0, 3).map((a, i) => (
                    <div key={a.id} style={{ marginTop: i > 0 ? '4px' : '0' }}>
                      {a.message || (a.ddls as { title?: string } | null)?.title || '未命名DDL'}
                    </div>
                  ))}
                  {missedAlarms.length > 3 && <div style={{ marginTop: '4px' }}>...等{missedAlarms.length}个</div>}
                </div>
              </div>
              <button onClick={() => {
                // 依次展示错过的闹铃
                const firstMissed = missedAlarms[0];
                if (firstMissed) {
                  showAlarmWithAutoHide(firstMissed);
                }
                setMissedAlarms(prev => prev.slice(1));
              }} style={{ 
                marginLeft: '12px', padding: '8px 14px', borderRadius: '8px', border: 'none',
                background: '#F59E0B', color: '#fff', fontSize: '13px', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap'
              }}>
                查看提醒
              </button>
              <button onClick={() => setMissedAlarms([])} style={{ 
                marginLeft: '8px', padding: '4px 8px', borderRadius: '6px', border: 'none',
                background: 'transparent', color: '#B45309', fontSize: '20px', cursor: 'pointer', lineHeight: 1
              }}>
                x
              </button>
            </div>
          </div>
        </div>
      )}
      
      {renderDetailView()}
      {renderRatingModal()}
      {renderCreateDDL()}
      {renderEditDDL()}
      {renderEditPublicDDL()}
      {renderLongPress()}
      {renderNotifications()}

      {/* Delete DDL Confirmation - global overlay */}
      {showDdlDeleteConfirm && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '20px' }}>
          <div style={{ background: '#fff', borderRadius: '16px', padding: '24px', width: '100%', maxWidth: '340px' }}>
            <div style={{ fontSize: '17px', fontWeight: 700, color: '#1E1E2E', marginBottom: '12px' }}>确认删除</div>
            <div style={{ fontSize: '14px', color: '#64748B', marginBottom: '20px', lineHeight: 1.6 }}>
              确定删除 <strong style={{ color: '#1E1E2E' }}>&ldquo;{ddlDeleteTarget?.title}&rdquo;</strong> ？<br />
              {(() => {
                const ddl = myDdls.find(d => d.id === ddlDeleteTarget?.id) || publicDdls.find(d => d.id === ddlDeleteTarget?.id);
                return ddl?.is_public ? '所有学生将收到删除通知，此操作不可恢复。' : '此操作不可恢复。';
              })()}
            </div>
            <div style={{ display: 'flex', gap: '10px' }}>
              <button onClick={() => { setShowDdlDeleteConfirm(false); setDdlDeleteTarget(null); }}
                style={{ flex: 1, padding: '12px', borderRadius: '8px', border: '1px solid #E2E8F0', background: '#fff', fontSize: '15px', fontWeight: 600, color: '#64748B', cursor: 'pointer' }}>
                取消
              </button>
              <button onClick={confirmDeleteDDL} disabled={isSubmitting}
                style={{ flex: 1, padding: '12px', borderRadius: '8px', border: 'none', background: isSubmitting ? '#FCA5A5' : '#DC2626', fontSize: '15px', fontWeight: 600, color: '#fff', cursor: isSubmitting ? 'not-allowed' : 'pointer' }}>
                {isSubmitting ? '删除中...' : '确认删除'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom Reminder Modal - 自定义提醒弹窗 */}
      {showCustomReminderModal && customReminderTarget && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '20px' }}>
          <div style={{ background: '#fff', borderRadius: '16px', padding: '24px', width: '100%', maxWidth: '380px', maxHeight: '80vh', overflowY: 'auto' }}>
            <div style={{ fontSize: '17px', fontWeight: 700, color: '#1E1E2E', marginBottom: '6px' }}>自定义提醒</div>
            <div style={{ fontSize: '13px', color: '#64748B', marginBottom: '16px' }}>
              为 <strong style={{ color: '#1E1E2E' }}>&ldquo;{customReminderTarget.title}&rdquo;</strong> 设置你的专属提醒时间
            </div>

            {/* 提醒时间列表 */}
            <div style={{ marginBottom: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <div style={{ fontSize: '13px', color: '#64748B' }}>提醒时间</div>
                <button
                  onClick={() => setCustomReminderTimes(p => [...p, { months: 0, weeks: 0, days: 1, hours: 0 }])}
                  style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid #F59E0B', background: '#FEF3C7', color: '#92400E', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>
                  + 添加提醒
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {customReminderTimes.map((rt, idx) => {
                  const previewDate = customReminderTarget.deadline
                    ? new Date(new Date(customReminderTarget.deadline).getTime() - calcReminderTotalMs(rt))
                    : null;
                  const isValid = !customReminderTarget.deadline || isReminderValid(customReminderTarget.deadline, rt);
                  return (
                    <div key={idx} style={{ background: '#F8FAFC', padding: '10px', borderRadius: '8px', border: !isValid ? '1px solid #EF4444' : '1px solid transparent' }}>
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                          <input type="number" min={0} value={rt.months}
                            onChange={e => { const newTimes = [...customReminderTimes]; newTimes[idx] = { ...newTimes[idx], months: Math.max(0, parseInt(e.target.value) || 0) }; setCustomReminderTimes(newTimes); }}
                            style={{ width: '48px', padding: '6px', borderRadius: '6px', border: '1px solid #E2E8F0', textAlign: 'center', fontSize: '14px', outline: 'none' }} />
                          <span style={{ fontSize: '13px', color: '#64748B' }}>月</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                          <input type="number" min={0} value={rt.weeks}
                            onChange={e => { const newTimes = [...customReminderTimes]; newTimes[idx] = { ...newTimes[idx], weeks: Math.max(0, parseInt(e.target.value) || 0) }; setCustomReminderTimes(newTimes); }}
                            style={{ width: '48px', padding: '6px', borderRadius: '6px', border: '1px solid #E2E8F0', textAlign: 'center', fontSize: '14px', outline: 'none' }} />
                          <span style={{ fontSize: '13px', color: '#64748B' }}>周</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                          <input type="number" min={0} value={rt.days}
                            onChange={e => { const newTimes = [...customReminderTimes]; newTimes[idx] = { ...newTimes[idx], days: Math.max(0, parseInt(e.target.value) || 0) }; setCustomReminderTimes(newTimes); }}
                            style={{ width: '48px', padding: '6px', borderRadius: '6px', border: '1px solid #E2E8F0', textAlign: 'center', fontSize: '14px', outline: 'none' }} />
                          <span style={{ fontSize: '13px', color: '#64748B' }}>天</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                          <input type="number" min={0} max={23} value={rt.hours}
                            onChange={e => { const newTimes = [...customReminderTimes]; newTimes[idx] = { ...newTimes[idx], hours: Math.min(23, Math.max(0, parseInt(e.target.value) || 0)) }; setCustomReminderTimes(newTimes); }}
                            style={{ width: '48px', padding: '6px', borderRadius: '6px', border: '1px solid #E2E8F0', textAlign: 'center', fontSize: '14px', outline: 'none' }} />
                          <span style={{ fontSize: '13px', color: '#64748B' }}>小时</span>
                        </div>
                        {customReminderTimes.length > 1 && (
                          <button type="button" onClick={() => setCustomReminderTimes(p => p.filter((_, i) => i !== idx))}
                            style={{ border: 'none', background: 'none', color: '#EF4444', fontSize: '16px', cursor: 'pointer', padding: '4px 6px', lineHeight: 1 }}>✕</button>
                        )}
                      </div>
                      {previewDate && !isNaN(previewDate.getTime()) && (
                        <div style={{ fontSize: '12px', color: isValid ? '#10B981' : '#EF4444', fontWeight: 500, marginTop: '4px' }}>
                          {previewDate.getMonth() + 1}/{previewDate.getDate()} {previewDate.getHours().toString().padStart(2, '0')}:{previewDate.getMinutes().toString().padStart(2, '0')}提醒
                        </div>
                      )}
                      {!isValid && <div style={{ fontSize: '11px', color: '#EF4444', fontWeight: 500, marginTop: '4px' }}>提醒时间须晚于现在</div>}
                    </div>
                  );
                })}
                {customReminderTarget.deadline && customReminderTimes.length > 1 && customReminderTimes.every(rt => isReminderValid(customReminderTarget.deadline, rt)) && !allRemindersValid(customReminderTarget.deadline, customReminderTimes) && (
                  <div style={{ fontSize: '11px', color: '#EF4444', fontWeight: 500, marginTop: '4px' }}>提醒时间之间至少间隔1分钟</div>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px' }}>
              <button onClick={() => { setShowCustomReminderModal(false); setCustomReminderTarget(null); }}
                style={{ flex: 1, padding: '12px', borderRadius: '8px', border: '1px solid #E2E8F0', background: '#fff', fontSize: '15px', fontWeight: 600, color: '#64748B', cursor: 'pointer' }}>
                取消
              </button>
              <button onClick={handleCustomReminderSubmit}
                style={{ flex: 1, padding: '12px', borderRadius: '8px', border: 'none', background: '#F59E0B', fontSize: '15px', fontWeight: 600, color: '#fff', cursor: 'pointer' }}>
                确认
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 推送通知引导弹窗 */}
      {showPushGuide && user && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
          <div style={{ background: '#fff', borderRadius: '16px', padding: '28px 24px', maxWidth: '340px', width: '100%', textAlign: 'center' }}>
            <div style={{ fontSize: '48px', marginBottom: '12px' }}>🔔</div>
            <h3 style={{ fontSize: '18px', fontWeight: 600, color: '#1E1E2E', marginBottom: '8px' }}>开启DDL提醒</h3>
            <p style={{ fontSize: '14px', color: '#64748B', marginBottom: '12px', lineHeight: 1.5 }}>
              允许通知后，切换到其他标签页也能收到提醒
            </p>
            <p style={{ fontSize: '12px', color: '#94A3B8', marginBottom: '20px', lineHeight: 1.5 }}>
              关闭浏览器后，下次打开时会自动检查错过的提醒。安装到手机桌面可获得更可靠的提醒体验。
            </p>
            <button
              onClick={async () => {
                await enablePushNotification();
                setShowPushGuide(false);
              }}
              style={{ width: '100%', padding: '14px', background: '#F59E0B', color: '#fff', border: 'none', borderRadius: '12px', fontSize: '16px', fontWeight: 600, cursor: 'pointer', marginBottom: '12px' }}
            >
              开启提醒
            </button>
            <button
              onClick={() => { setShowPushGuide(false); localStorage.setItem('pushGuideDismissed', '1'); }}
              style={{ width: '100%', padding: '10px', background: 'transparent', color: '#64748B', border: 'none', fontSize: '14px', cursor: 'pointer' }}
            >
              暂不需要
            </button>
          </div>
        </div>
      )}

      {/* 安装确认弹窗 */}
      {showInstallDialog && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 1000, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}
          onClick={() => setShowInstallDialog(false)}>
          <div style={{ background: '#fff', borderRadius: '20px 20px 0 0', padding: '24px 20px 32px', width: '100%', maxWidth: '480px', animation: 'slideUp 0.3s ease-out' }}
            onClick={e => e.stopPropagation()}>
            <div style={{ width: '36px', height: '4px', borderRadius: '2px', background: '#E2E8F0', margin: '0 auto 20px' }} />
            <div style={{ textAlign: 'center', marginBottom: '20px' }}>
              <div style={{ width: '56px', height: '56px', borderRadius: '14px', background: 'linear-gradient(135deg, #F59E0B, #D97706)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '24px', fontWeight: 700, color: '#fff', margin: '0 auto 12px' }}>D</div>
              <div style={{ fontSize: '17px', fontWeight: 600, color: '#1E1E2E' }}>安装 DDL 到桌面</div>
              <div style={{ fontSize: '14px', color: '#64748B', marginTop: '6px', lineHeight: 1.5 }}>
                {canInstall
                  ? <>点击确认安装，添加到桌面后<br/>关闭浏览器也能收到截止日期提醒</>
                  : <>安装后可像App一样使用<br/>关闭浏览器也能收到截止日期提醒</>}
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <button
                onClick={async () => {
                  if (canInstall && installPrompt) {
                    await handleInstallApp();
                  } else {
                    // 非Chrome环境：引导用户通过浏览器菜单安装
                    const ua = navigator.userAgent.toLowerCase();
                    let guide = '';
                    if (ua.includes('micromessenger') || ua.includes('wxwork')) {
                      guide = '请点击右上角 ··· 按钮，选择「添加到桌面」';
                    } else if (ua.includes('edg/')) {
                      guide = '请点击地址栏右侧的安装图标，或点击菜单 → 应用 → 「将此站点作为应用安装」';
                    } else if (ua.includes('safari') && !ua.includes('chrome')) {
                      guide = '请点击底部分享按钮，选择「添加到主屏幕」';
                    } else if (ua.includes('chrome')) {
                      guide = '请点击地址栏右侧的安装图标，或点击菜单 → 「安装DDL」';
                    } else {
                      guide = '请点击浏览器菜单，选择「安装应用」或「添加到主屏幕」';
                    }
                    alert(guide);
                  }
                  setShowInstallDialog(false);
                }}
                style={{ width: '100%', padding: '14px', borderRadius: '12px', border: 'none', background: '#F59E0B', color: '#fff', fontSize: '16px', fontWeight: 600, cursor: 'pointer' }}>
                {canInstall ? '确认安装' : '了解安装方式'}
              </button>
              <button
                onClick={() => setShowInstallDialog(false)}
                style={{ width: '100%', padding: '12px', borderRadius: '12px', border: 'none', background: 'transparent', color: '#64748B', fontSize: '14px', cursor: 'pointer' }}>
                暂不安装
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
