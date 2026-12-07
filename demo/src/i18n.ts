export type Lang = "en" | "zh";

const STORAGE_KEY = "lendloop-demo-lang";

/** Priority: ?lang= URL parameter, then localStorage, then navigator.language, default en. */
export function detectLang(): Lang {
  const param = new URLSearchParams(window.location.search).get("lang");
  if (param === "zh" || param === "en") return param;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "zh" || stored === "en") return stored;
  } catch {
    // localStorage may be blocked in some iframe contexts; fall through.
  }
  return navigator.language.toLowerCase().startsWith("zh") ? "zh" : "en";
}

export function persistLang(lang: Lang): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Best effort only.
  }
}

const en = {
  appTagline: "Borrow what you need. Lend what you don’t.",
  demoBanner: "Interactive demo with preset data · 预设数据交互演示",
  roleLabel: "Acting as",
  roleBorrower: "Borrower",
  roleOwner: "Owner",
  roleHint: "In the real app these are two neighbors. Here you play both sides.",
  reset: "Reset demo",
  langToggle: "中文",

  shelfTitle: "Tool shelf",
  shelfNote: "Three preset tools owned by Sam. Pick one and send a request.",
  available: "Available",
  onLoan: "On loan",
  returnPending: "Return pending",
  requestedBadge: "Requested",
  requestThisTool: "Request this tool",

  dialogTitle: "Request this tool",
  dialogFor: "You are asking Sam to lend you:",
  chooseWindow: "Choose a loan window",
  dateBasisNote: "Dates use UTC. Preset ranges replace the full calendar picker in this demo.",
  sendRequest: "Send request",
  dialogBack: "Back",

  myRequests: "My requests",
  incoming: "Incoming requests",
  activeGroup: "Active",
  historyGroup: "History",
  emptyActiveBorrower: "No active requests yet. Pick a tool from the shelf and send your first request.",
  emptyActiveOwner: "Nothing waiting for you. When the borrower sends a request it shows up here.",
  emptyHistory: "Nothing here yet.",
  loanWindow: "Loan window",

  approve: "Approve",
  reject: "Reject",
  cancelAction: "Cancel",
  requestReturn: "Request return",
  confirmReturned: "Confirm returned",
  markReturned: "Mark returned",
  awaitingOwner: "Awaiting owner confirmation",

  status: {
    requested: "Requested",
    approved: "Approved",
    rejected: "Rejected",
    cancelled: "Cancelled",
    returnRequested: "Return requested",
    returned: "Returned",
  },

  feedback: {
    requestSent: "Request sent. Switch to the Owner role to approve it.",
    approved: "Loan approved. This tool is unavailable until it is returned or cancelled.",
    rejected: "Request rejected. The tool stays on the shelf.",
    cancelled: "Loan cancelled.",
    returnRequested: "Return requested. The owner can now confirm receipt.",
    returned: "Returned. This tool is available on the shelf again.",
  },

  tools: {
    drill: { name: "Cordless Drill", description: "18V brushless drill with two batteries and a bit set." },
    ladder: { name: "Step Ladder", description: "Three-step folding ladder, rated to 150 kg." },
    mower: { name: "Lawn Mower", description: "Cordless rotary mower for small city lawns." },
  },

  windowPresets: {
    next3: "Next 3 days",
    nextWeek: "Next week",
    weekend: "Coming weekend",
  },

  footerNote: "Good tools should spend more time in use than in storage.",
  sourceLink: "Source code",
} as const;

import type { LoanStatus, ToolId } from "./machine";

export interface Dictionary {
  appTagline: string;
  demoBanner: string;
  roleLabel: string;
  roleBorrower: string;
  roleOwner: string;
  roleHint: string;
  reset: string;
  langToggle: string;
  shelfTitle: string;
  shelfNote: string;
  available: string;
  onLoan: string;
  returnPending: string;
  requestedBadge: string;
  requestThisTool: string;
  dialogTitle: string;
  dialogFor: string;
  chooseWindow: string;
  dateBasisNote: string;
  sendRequest: string;
  dialogBack: string;
  myRequests: string;
  incoming: string;
  activeGroup: string;
  historyGroup: string;
  emptyActiveBorrower: string;
  emptyActiveOwner: string;
  emptyHistory: string;
  loanWindow: string;
  approve: string;
  reject: string;
  cancelAction: string;
  requestReturn: string;
  confirmReturned: string;
  markReturned: string;
  awaitingOwner: string;
  status: Record<LoanStatus, string>;
  feedback: {
    requestSent: string;
    approved: string;
    rejected: string;
    cancelled: string;
    returnRequested: string;
    returned: string;
  };
  tools: Record<ToolId, { name: string; description: string }>;
  windowPresets: Record<"next3" | "nextWeek" | "weekend", string>;
  footerNote: string;
  sourceLink: string;
}

const zh: Dictionary = {
  appTagline: "借你所需，借出闲置。",
  demoBanner: "Interactive demo with preset data · 预设数据交互演示",
  roleLabel: "当前角色",
  roleBorrower: "借用人",
  roleOwner: "物主",
  roleHint: "真实应用中这是两位邻居；演示里你一人分饰两角。",
  reset: "重置演示",
  langToggle: "EN",

  shelfTitle: "工具货架",
  shelfNote: "Sam 名下的三件预设工具，选一件发起申请。",
  available: "可借",
  onLoan: "借出中",
  returnPending: "待确认归还",
  requestedBadge: "已申请",
  requestThisTool: "申请借用",

  dialogTitle: "申请借用",
  dialogFor: "你正在向 Sam 申请借用：",
  chooseWindow: "选择借用时段",
  dateBasisNote: "日期以 UTC 为准。演示中以预设时段替代完整日历选择器。",
  sendRequest: "提交申请",
  dialogBack: "返回",

  myRequests: "我的申请",
  incoming: "收到的申请",
  activeGroup: "进行中",
  historyGroup: "历史记录",
  emptyActiveBorrower: "还没有进行中的申请。从货架上挑一件工具，发出第一个申请吧。",
  emptyActiveOwner: "暂无待处理事项。借用人发起申请后会出现在这里。",
  emptyHistory: "暂无记录。",
  loanWindow: "借用时段",

  approve: "批准",
  reject: "拒绝",
  cancelAction: "取消",
  requestReturn: "申请归还",
  confirmReturned: "确认归还",
  markReturned: "标记已归还",
  awaitingOwner: "等待物主确认",

  status: {
    requested: "待批准",
    approved: "已批准",
    rejected: "已拒绝",
    cancelled: "已取消",
    returnRequested: "申请归还中",
    returned: "已归还",
  },

  feedback: {
    requestSent: "申请已发出。切换到物主角色即可批准。",
    approved: "已批准。归还或取消前，该工具不可再借。",
    rejected: "已拒绝该申请，工具仍在货架上。",
    cancelled: "已取消。",
    returnRequested: "已申请归还，等待物主确认收到。",
    returned: "已归还，工具重新上架可借。",
  },

  tools: {
    drill: { name: "无线电钻", description: "18V 无刷电钻，配双电池与批头套装。" },
    ladder: { name: "折叠梯", description: "三步折叠梯，承重 150 公斤。" },
    mower: { name: "割草机", description: "无线旋刀割草机，适合小型草坪。" },
  },

  windowPresets: {
    next3: "未来 3 天",
    nextWeek: "下周起 7 天",
    weekend: "本周末",
  },

  footerNote: "好工具应该多在使用中，少在储物柜里。",
  sourceLink: "源代码",
};

export const dictionaries: Record<Lang, Dictionary> = { en, zh };
