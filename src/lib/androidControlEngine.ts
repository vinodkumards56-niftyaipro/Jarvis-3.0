import type {
  AndroidActionTool,
  AndroidAppDefinition,
  AndroidDeviceState,
  AndroidNotification,
  AndroidPhoneSettings,
  AndroidUiNode,
  AndroidWorkflowStep,
} from '../types/jarvis';

declare global {
  interface Window {
    JarvisAndroid?: {
      executeAction?: (payloadJson: string) => string | void;
      getDeviceInfo?: () => string;
    };
  }
}

export const ANDROID_APPS: AndroidAppDefinition[] = [
  {
    id: 'settings',
    name: 'Settings',
    packageName: 'com.android.settings',
    category: 'System',
    defaultScreen: 'main',
    screens: {
      main: {
        title: 'Settings',
        subtitle: 'Device & system controls',
        nodes: [
          { id: 'network', label: 'Network & Internet', role: 'list-item', nextScreen: 'network', risk: 'low' },
          { id: 'connected', label: 'Connected Devices & Bluetooth', role: 'list-item', nextScreen: 'connected', risk: 'low' },
          { id: 'display', label: 'Display & Brightness', role: 'list-item', nextScreen: 'display', risk: 'low' },
          { id: 'sound', label: 'Sound & Do Not Disturb', role: 'list-item', nextScreen: 'sound', risk: 'low' },
          { id: 'battery', label: 'Battery & Saver', role: 'list-item', nextScreen: 'battery', risk: 'low' },
        ],
      },
      network: {
        title: 'Network & Internet',
        subtitle: 'Wi-Fi, Hotspot & Airplane Mode',
        nodes: [
          { id: 'wifi_toggle', label: 'Toggle Wi-Fi', role: 'toggle', risk: 'medium' },
          { id: 'hotspot_toggle', label: 'Toggle Mobile Hotspot', role: 'toggle', risk: 'medium' },
          { id: 'airplane_toggle', label: 'Toggle Airplane Mode', role: 'toggle', risk: 'high' },
        ],
      },
      connected: {
        title: 'Connected Devices',
        subtitle: 'Bluetooth & paired accessories',
        nodes: [
          { id: 'bt_toggle', label: 'Toggle Bluetooth', role: 'toggle', risk: 'medium' },
          { id: 'pair_new', label: 'Pair New Device', role: 'button', risk: 'medium' },
        ],
      },
      display: {
        title: 'Display',
        subtitle: 'Brightness, Rotation & Timeout',
        nodes: [
          { id: 'brightness_low', label: 'Set Low Brightness (25%)', role: 'button', risk: 'low' },
          { id: 'brightness_high', label: 'Set High Brightness (85%)', role: 'button', risk: 'low' },
          { id: 'rotate_toggle', label: 'Toggle Auto-Rotate', role: 'toggle', risk: 'low' },
        ],
      },
      sound: {
        title: 'Sound & Vibration',
        subtitle: 'Media, Ring & Do Not Disturb',
        nodes: [
          { id: 'dnd_toggle', label: 'Toggle Do Not Disturb', role: 'toggle', risk: 'medium' },
          { id: 'mute_ring', label: 'Mute Ring Volume', role: 'button', risk: 'low' },
        ],
      },
      battery: {
        title: 'Battery',
        subtitle: 'Power profile & Battery Saver',
        nodes: [
          { id: 'saver_toggle', label: 'Toggle Battery Saver', role: 'toggle', risk: 'low' },
        ],
      },
    },
  },
  {
    id: 'messages',
    name: 'Messages',
    packageName: 'com.google.android.apps.messaging',
    category: 'Communication',
    defaultScreen: 'main',
    screens: {
      main: {
        title: 'Messages',
        subtitle: 'SMS & RCS Conversations',
        nodes: [
          { id: 'thread_marcus', label: 'Marcus Chen — Design sync update', role: 'list-item', nextScreen: 'compose', risk: 'low' },
          { id: 'thread_mom', label: 'Home Family Group — Dinner at 7:30', role: 'list-item', nextScreen: 'compose', risk: 'low' },
          { id: 'new_chat', label: 'Start New Chat', role: 'button', nextScreen: 'compose', risk: 'low' },
        ],
      },
      compose: {
        title: 'Conversation',
        subtitle: 'Draft & Send SMS',
        nodes: [
          { id: 'recipient', label: 'Recipient', role: 'input', value: 'Marcus Chen', risk: 'medium' },
          { id: 'message_body', label: 'Message Input', role: 'input', value: '', risk: 'medium' },
          { id: 'send_btn', label: 'Send Message', role: 'button', risk: 'high' },
        ],
      },
    },
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    packageName: 'com.whatsapp',
    category: 'Communication',
    defaultScreen: 'main',
    screens: {
      main: {
        title: 'WhatsApp',
        subtitle: 'Encrypted Chats',
        nodes: [
          { id: 'wa_search', label: 'Search Chats', role: 'input', value: '', risk: 'low' },
          { id: 'wa_priya', label: 'Priya Sharma — Shared flight itinerary', role: 'list-item', nextScreen: 'chat', risk: 'low' },
          { id: 'wa_ops', label: 'Engineering Ops — Build #412 green', role: 'list-item', nextScreen: 'chat', risk: 'low' },
        ],
      },
      chat: {
        title: 'WhatsApp Chat',
        subtitle: 'Direct Thread',
        nodes: [
          { id: 'wa_reply_input', label: 'Reply Input', role: 'input', value: '', risk: 'medium' },
          { id: 'wa_send', label: 'Send WhatsApp Reply', role: 'button', risk: 'high' },
        ],
      },
    },
  },
  {
    id: 'gmail',
    name: 'Gmail',
    packageName: 'com.google.android.gm',
    category: 'Communication',
    defaultScreen: 'main',
    screens: {
      main: {
        title: 'Gmail · Primary',
        subtitle: '3 unread messages',
        nodes: [
          { id: 'mail_search', label: 'Search Mail', role: 'input', value: '', risk: 'low' },
          { id: 'mail_elena', label: 'Elena Vance — Q4 Prototype BOM Sign-off', role: 'list-item', nextScreen: 'compose', risk: 'low' },
          { id: 'mail_compose', label: 'Compose Email', role: 'button', nextScreen: 'compose', risk: 'low' },
        ],
      },
      compose: {
        title: 'Compose Email',
        subtitle: 'Draft message',
        nodes: [
          { id: 'mail_to', label: 'To', role: 'input', value: 'elena@orbital-labs.io', risk: 'medium' },
          { id: 'mail_subject', label: 'Subject', role: 'input', value: 'Re: Q4 Prototype BOM Sign-off', risk: 'medium' },
          { id: 'mail_body', label: 'Email Body', role: 'input', value: '', risk: 'medium' },
          { id: 'mail_send', label: 'Send Email', role: 'button', risk: 'high' },
        ],
      },
    },
  },
  {
    id: 'youtube',
    name: 'YouTube',
    packageName: 'com.google.android.youtube',
    category: 'Media',
    defaultScreen: 'main',
    screens: {
      main: {
        title: 'YouTube',
        subtitle: 'Home Feed',
        nodes: [
          { id: 'yt_search_btn', label: 'Search YouTube', role: 'button', nextScreen: 'search', risk: 'low' },
          { id: 'yt_sub_tab', label: 'Subscriptions', role: 'tab', risk: 'low' },
          { id: 'yt_rec_1', label: 'Deep Focus Ambient Soundscape (3h)', role: 'list-item', nextScreen: 'player', risk: 'low' },
        ],
      },
      search: {
        title: 'YouTube Search',
        subtitle: 'Find videos & channels',
        nodes: [
          { id: 'yt_query', label: 'Search Query', role: 'input', value: '', risk: 'low' },
          { id: 'yt_submit', label: 'Submit Search', role: 'button', nextScreen: 'player', risk: 'low' },
          { id: 'yt_first_result', label: 'Play First Result', role: 'button', nextScreen: 'player', risk: 'low' },
        ],
      },
      player: {
        title: 'Now Playing',
        subtitle: 'YouTube Video Player',
        nodes: [
          { id: 'yt_play_pause', label: 'Play / Pause', role: 'button', risk: 'low' },
          { id: 'yt_fullscreen', label: 'Toggle Fullscreen', role: 'button', risk: 'low' },
        ],
      },
    },
  },
  {
    id: 'spotify',
    name: 'Spotify',
    packageName: 'com.spotify.music',
    category: 'Media',
    defaultScreen: 'main',
    screens: {
      main: {
        title: 'Spotify',
        subtitle: 'Your Library & Playlists',
        nodes: [
          { id: 'sp_search', label: 'Search Music', role: 'input', value: '', risk: 'low' },
          { id: 'sp_focus', label: 'Play Deep Focus Playlist', role: 'button', risk: 'low' },
          { id: 'sp_next', label: 'Next Track', role: 'button', risk: 'low' },
        ],
      },
    },
  },
  {
    id: 'maps',
    name: 'Google Maps',
    packageName: 'com.google.android.apps.maps',
    category: 'Navigation',
    defaultScreen: 'main',
    screens: {
      main: {
        title: 'Google Maps',
        subtitle: 'Explore & Live Navigation',
        nodes: [
          { id: 'maps_dest', label: 'Destination Search', role: 'input', value: '', risk: 'low' },
          { id: 'maps_directions', label: 'Get Directions', role: 'button', nextScreen: 'route', risk: 'low' },
          { id: 'maps_work', label: 'Navigate to Work', role: 'button', nextScreen: 'route', risk: 'low' },
        ],
      },
      route: {
        title: 'Route Preview',
        subtitle: 'Fastest route via live traffic',
        nodes: [
          { id: 'maps_start_nav', label: 'Start Navigation', role: 'button', risk: 'medium' },
          { id: 'maps_share_eta', label: 'Share Live ETA', role: 'button', risk: 'high' },
        ],
      },
    },
  },
  {
    id: 'calendar',
    name: 'Calendar',
    packageName: 'com.google.android.calendar',
    category: 'Productivity',
    defaultScreen: 'main',
    screens: {
      main: {
        title: 'Calendar · Today',
        subtitle: '2 upcoming events',
        nodes: [
          { id: 'cal_ev_1', label: '2:00 PM — Product Architecture Sync', role: 'list-item', risk: 'low' },
          { id: 'cal_ev_2', label: '4:00 PM — Hardware Prototype Sign-off', role: 'list-item', risk: 'low' },
          { id: 'cal_new', label: 'Create Event', role: 'button', nextScreen: 'create', risk: 'low' },
        ],
      },
      create: {
        title: 'New Calendar Event',
        subtitle: 'Schedule entry',
        nodes: [
          { id: 'cal_title', label: 'Event Title', role: 'input', value: '', risk: 'medium' },
          { id: 'cal_time', label: 'Event Time', role: 'input', value: 'Tomorrow 10:00 AM', risk: 'medium' },
          { id: 'cal_save', label: 'Save Event', role: 'button', nextScreen: 'main', risk: 'medium' },
        ],
      },
    },
  },
  {
    id: 'clock',
    name: 'Clock',
    packageName: 'com.google.android.deskclock',
    category: 'Productivity',
    defaultScreen: 'main',
    screens: {
      main: {
        title: 'Clock & Alarms',
        subtitle: 'Alarms and Focus Timers',
        nodes: [
          { id: 'alarm_7', label: '07:00 AM Weekday Alarm', role: 'toggle', checked: true, risk: 'low' },
          { id: 'timer_input', label: 'Timer Duration', role: 'input', value: '25 min', risk: 'low' },
          { id: 'timer_start', label: 'Start Timer', role: 'button', risk: 'low' },
        ],
      },
    },
  },
  {
    id: 'chrome',
    name: 'Chrome',
    packageName: 'com.android.chrome',
    category: 'Navigation',
    defaultScreen: 'main',
    screens: {
      main: {
        title: 'Chrome Browser',
        subtitle: 'New Tab',
        nodes: [
          { id: 'chrome_url', label: 'Address or Search Bar', role: 'input', value: '', risk: 'low' },
          { id: 'chrome_go', label: 'Open Page', role: 'button', risk: 'low' },
          { id: 'chrome_bookmarks', label: 'Bookmarks', role: 'button', risk: 'low' },
        ],
      },
    },
  },
  {
    id: 'phone',
    name: 'Phone',
    packageName: 'com.google.android.dialer',
    category: 'Communication',
    defaultScreen: 'main',
    screens: {
      main: {
        title: 'Phone Dialer',
        subtitle: 'Recents & Contacts',
        nodes: [
          { id: 'dial_number', label: 'Phone Number or Contact', role: 'input', value: '', risk: 'medium' },
          { id: 'dial_call', label: 'Place Call', role: 'button', risk: 'high' },
        ],
      },
    },
  },
  {
    id: 'notes',
    name: 'Keep Notes',
    packageName: 'com.google.android.keep',
    category: 'Productivity',
    defaultScreen: 'main',
    screens: {
      main: {
        title: 'Keep Notes',
        subtitle: 'Quick mobile scratchpad',
        nodes: [
          { id: 'note_title', label: 'Note Title', role: 'input', value: '', risk: 'low' },
          { id: 'note_body', label: 'Note Body', role: 'input', value: '', risk: 'low' },
          { id: 'note_save', label: 'Save Note', role: 'button', risk: 'low' },
        ],
      },
    },
  },
];

export const INITIAL_ANDROID_NOTIFICATIONS: AndroidNotification[] = [
  {
    id: 'notif-1',
    appId: 'messages',
    appName: 'Messages',
    sender: 'Marcus Chen',
    title: 'Marcus Chen',
    body: 'Running 10 minutes late for the design review. Can we start with the Android agent demo?',
    timestamp: '2m ago',
    read: false,
    priority: 'high',
    canReply: true,
  },
  {
    id: 'notif-2',
    appId: 'gmail',
    appName: 'Gmail',
    sender: 'Elena Vance',
    title: 'Q4 Hardware Prototype BOM Sign-off',
    body: 'Please confirm optical calibration sign-off before 4:00 PM today so we can release the order.',
    timestamp: '14m ago',
    read: false,
    priority: 'high',
    canReply: true,
  },
  {
    id: 'notif-3',
    appId: 'whatsapp',
    appName: 'WhatsApp',
    sender: 'Priya Sharma',
    title: 'Priya Sharma',
    body: 'Landed safely! Heading to baggage claim now — see you in 35 mins.',
    timestamp: '28m ago',
    read: false,
    priority: 'normal',
    canReply: true,
  },
  {
    id: 'notif-4',
    appId: 'calendar',
    appName: 'Calendar',
    sender: 'Calendar Alert',
    title: 'Upcoming: Product Architecture Sync',
    body: 'Starts in 30 minutes · Conference Room B / Meet Link',
    timestamp: '35m ago',
    read: true,
    priority: 'normal',
    canReply: false,
  },
];

export const INITIAL_ANDROID_SETTINGS: AndroidPhoneSettings = {
  wifi: true,
  bluetooth: true,
  doNotDisturb: false,
  airplaneMode: false,
  flashlight: false,
  locationGps: true,
  batterySaver: false,
  autoRotate: true,
  hotspot: false,
  brightnessPct: 68,
  mediaVolumePct: 55,
  ringVolumePct: 70,
  screenTimeoutSec: 60,
};

export const INITIAL_ANDROID_DEVICE_STATE: AndroidDeviceState = {
  currentAppId: null,
  currentScreenId: 'home',
  navStack: [],
  recentsOpen: false,
  scrollPosition: 0,
  fieldValues: {},
  notifications: INITIAL_ANDROID_NOTIFICATIONS,
  phoneSettings: INITIAL_ANDROID_SETTINGS,
  batteryPct: 84,
  lastActionNote: 'Android Control Agent standby on Home Screen.',
  bridgeMode: 'virtual-console',
  companionBridgeUrl: 'http://127.0.0.1:8765',
  requireScreenApproval: true,
  requireSettingsApproval: false,
};

export const ANDROID_WORKFLOW_TEMPLATES: {
  id: string;
  label: string;
  summary: string;
  goal: string;
}[] = [
  {
    id: 'awf-notifs',
    label: 'Read & Reply to Urgent Notification',
    summary: 'Reads unread alerts, opens Messages, and drafts an approved reply',
    goal: 'Read all unread Android notifications, then reply to Marcus Chen saying "Sounds good, we will start with the Android agent demo."',
  },
  {
    id: 'awf-night',
    label: 'Night Focus Phone Mode',
    summary: 'DND ON, Brightness 20%, Media 15%, Battery Saver ON',
    goal: 'Enable Do Not Disturb, lower screen brightness to 20%, set media volume to 15%, turn on Battery Saver, and return to Home Screen.',
  },
  {
    id: 'awf-youtube',
    label: 'YouTube Deep Focus Launch',
    summary: 'Opens YouTube, searches focus beats, sets media volume 45%',
    goal: 'Open YouTube, tap Search YouTube, type "lofi deep focus beats" into Search Query, tap Play First Result, and set media volume to 45%.',
  },
  {
    id: 'awf-commute',
    label: 'Commute Navigation Ready',
    summary: 'Enables GPS & Bluetooth, opens Maps, routes to Work',
    goal: 'Ensure Location GPS and Bluetooth are turned on, open Google Maps, tap Navigate to Work, and tap Start Navigation.',
  },
  {
    id: 'awf-meeting',
    label: 'Meeting Quiet Setup',
    summary: 'Reads Calendar alert, enables DND, mutes ring, opens Calendar',
    goal: 'Read Calendar notifications, turn on Do Not Disturb, set ring volume to 0%, and open the Calendar app.',
  },
];

export function getAppByIdOrName(query: string): AndroidAppDefinition | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  return (
    ANDROID_APPS.find(
      (a) =>
        a.id === q ||
        a.name.toLowerCase() === q ||
        a.packageName.toLowerCase() === q ||
        a.name.toLowerCase().includes(q) ||
        q.includes(a.id),
    ) ?? null
  );
}

export function getCurrentScreen(device: AndroidDeviceState): {
  app: AndroidAppDefinition | null;
  title: string;
  subtitle: string;
  nodes: AndroidUiNode[];
} {
  if (!device.currentAppId) {
    return {
      app: null,
      title: 'Home Screen',
      subtitle: 'Installed Android Apps',
      nodes: ANDROID_APPS.map((a) => ({
        id: `launch_${a.id}`,
        label: a.name,
        role: 'button',
        risk: 'low',
      })),
    };
  }
  const app = ANDROID_APPS.find((a) => a.id === device.currentAppId) ?? null;
  if (!app) {
    return { app: null, title: 'Home Screen', subtitle: 'Launcher', nodes: [] };
  }
  const screen = app.screens[device.currentScreenId] ?? app.screens[app.defaultScreen];
  return {
    app,
    title: screen.title,
    subtitle: screen.subtitle,
    nodes: screen.nodes,
  };
}

export function buildAndroidDeviceSnapshot(device: AndroidDeviceState): string {
  const screen = getCurrentScreen(device);
  const unread = device.notifications.filter((n) => !n.read);
  const ps = device.phoneSettings;
  return [
    `Foreground App: ${screen.app ? `${screen.app.name} (${screen.app.packageName}) — Screen: ${device.currentScreenId}` : 'Home Screen'}`,
    `Battery: ${device.batteryPct}%`,
    `Installed Apps: ${ANDROID_APPS.map((a) => `${a.name} (${a.id})`).join(', ')}`,
    `Visible Screen Nodes (${screen.nodes.length}):`,
    ...screen.nodes.map((n) => {
      const key = `${device.currentAppId ?? 'home'}:${device.currentScreenId}:${n.id}`;
      const val = device.fieldValues[key] ?? n.value;
      return `  - [${n.role}] "${n.label}"${val ? ` (value: "${val}")` : ''}${n.nextScreen ? ` -> ${n.nextScreen}` : ''}`;
    }),
    `Notifications (${unread.length} unread / ${device.notifications.length} total):`,
    ...device.notifications.map(
      (n) => `  - [${n.read ? 'READ' : 'UNREAD'}][${n.appName}] ${n.sender}: ${n.title} — ${n.body.slice(0, 120)}`,
    ),
    `Phone Settings:`,
    `  wifi=${ps.wifi}, bluetooth=${ps.bluetooth}, doNotDisturb=${ps.doNotDisturb}, airplaneMode=${ps.airplaneMode}, flashlight=${ps.flashlight}, locationGps=${ps.locationGps}, batterySaver=${ps.batterySaver}, autoRotate=${ps.autoRotate}, hotspot=${ps.hotspot}`,
    `  brightnessPct=${ps.brightnessPct}%, mediaVolumePct=${ps.mediaVolumePct}%, ringVolumePct=${ps.ringVolumePct}%, screenTimeoutSec=${ps.screenTimeoutSec}s`,
  ].join('\n');
}

const VALID_ANDROID_TOOLS = new Set<AndroidActionTool>([
  'open_app',
  'navigate_screen',
  'tap_element',
  'type_text',
  'scroll_screen',
  'press_back',
  'press_home',
  'open_recents',
  'read_notifications',
  'dismiss_notification',
  'reply_notification',
  'set_phone_setting',
  'read_device_status',
]);

export function normalizeAndroidTool(raw: unknown): AndroidActionTool {
  const s = String(raw ?? '').trim().toLowerCase() as AndroidActionTool;
  return VALID_ANDROID_TOOLS.has(s) ? s : 'read_device_status';
}

export function getAndroidToolLabel(tool: AndroidActionTool): string {
  const map: Record<AndroidActionTool, string> = {
    open_app: 'Open App',
    navigate_screen: 'Navigate Screen',
    tap_element: 'Tap Screen Element',
    type_text: 'Type Text',
    scroll_screen: 'Scroll Screen',
    press_back: 'Press Back',
    press_home: 'Go Home',
    open_recents: 'Open Recents',
    read_notifications: 'Read Notifications',
    dismiss_notification: 'Dismiss Notification',
    reply_notification: 'Reply to Notification',
    set_phone_setting: 'Update Phone Setting',
    read_device_status: 'Read Device Status',
  };
  return map[tool] ?? tool;
}

export function shouldApproveAndroidStep(
  step: Pick<AndroidWorkflowStep, 'tool' | 'riskLevel' | 'requiresApproval' | 'args'>,
  device: AndroidDeviceState,
): boolean {
  if (step.tool === 'reply_notification') return true;
  if (step.tool === 'set_phone_setting' && step.args?.setting === 'airplaneMode' && step.args?.boolValue === true) {
    return true;
  }
  if (step.tool === 'tap_element' || step.tool === 'type_text') {
    return device.requireScreenApproval || step.riskLevel === 'high' || step.requiresApproval;
  }
  if (step.tool === 'set_phone_setting') {
    return device.requireSettingsApproval || step.riskLevel === 'high';
  }
  return step.riskLevel === 'high' || step.requiresApproval;
}

async function dispatchExternalBridgeIfActive(
  device: AndroidDeviceState,
  tool: AndroidActionTool,
  args: Record<string, unknown>,
): Promise<string | null> {
  if (device.bridgeMode === 'webview-bridge' && typeof window.JarvisAndroid?.executeAction === 'function') {
    try {
      const res = window.JarvisAndroid.executeAction(JSON.stringify({ tool, args }));
      return res ? `Native WebView Bridge: ${res}` : 'Dispatched to Native Android WebView Bridge.';
    } catch {
      return null;
    }
  }
  if (device.bridgeMode === 'companion-http') {
    try {
      const res = await fetch('/api/android-bridge/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl: device.companionBridgeUrl, tool, args }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        return `ADB Companion Bridge: ${data.message || 'Executed on paired Android device.'}`;
      }
    } catch {
      // Fall back to interactive console execution cleanly
    }
  }
  return null;
}

export async function executeAndroidStep(
  step: AndroidWorkflowStep,
  currentDevice: AndroidDeviceState,
  updateDevice: (updater: (prev: AndroidDeviceState) => AndroidDeviceState) => void,
): Promise<{ output: string; nextStatePreview?: AndroidDeviceState }> {
  const args = step.args ?? {};
  const bridgeNote = await dispatchExternalBridgeIfActive(currentDevice, step.tool, args);
  const suffix = bridgeNote ? ` (${bridgeNote})` : '';

  // Subtle realistic pacing so operator sees screen transitions live
  await new Promise((r) => setTimeout(r, 260));

  switch (step.tool) {
    case 'open_app': {
      const query = String(args.app ?? step.target ?? '').trim();
      const app = getAppByIdOrName(query);
      if (!app) {
        throw new Error(`App "${query}" is not installed on this Android device.`);
      }
      updateDevice((prev) => ({
        ...prev,
        navStack: [
          ...prev.navStack.slice(-10),
          { appId: prev.currentAppId, screenId: prev.currentScreenId },
        ],
        currentAppId: app.id,
        currentScreenId: app.defaultScreen,
        recentsOpen: false,
        scrollPosition: 0,
        lastActionNote: `Opened ${app.name} (${app.packageName})`,
      }));
      return {
        output: `Opened ${app.name} (${app.packageName}) on screen "${app.defaultScreen}".${suffix}`,
      };
    }

    case 'navigate_screen': {
      const targetScreen = String(args.screen ?? step.target ?? 'main').trim().toLowerCase();
      const activeApp = ANDROID_APPS.find((a) => a.id === currentDevice.currentAppId);
      if (!activeApp) {
        throw new Error('No foreground app is currently open. Open an app first.');
      }
      const matchedKey =
        Object.keys(activeApp.screens).find(
          (k) =>
            k.toLowerCase() === targetScreen ||
            activeApp.screens[k].title.toLowerCase().includes(targetScreen),
        ) ?? activeApp.defaultScreen;
      updateDevice((prev) => ({
        ...prev,
        navStack: [
          ...prev.navStack.slice(-10),
          { appId: prev.currentAppId, screenId: prev.currentScreenId },
        ],
        currentScreenId: matchedKey,
        recentsOpen: false,
        scrollPosition: 0,
        lastActionNote: `Navigated to ${activeApp.name} → ${activeApp.screens[matchedKey].title}`,
      }));
      return {
        output: `Navigated to "${activeApp.screens[matchedKey].title}" in ${activeApp.name}.${suffix}`,
      };
    }

    case 'tap_element': {
      const targetText = String(args.targetText ?? step.target ?? '').trim();
      const screen = getCurrentScreen(currentDevice);
      const q = targetText.toLowerCase();
      const node = screen.nodes.find(
        (n) => n.label.toLowerCase().includes(q) || n.id.toLowerCase().includes(q) || q.includes(n.label.toLowerCase()),
      );

      // Home screen app launch shortcut
      if (!currentDevice.currentAppId) {
        const app = getAppByIdOrName(targetText);
        if (app) {
          updateDevice((prev) => ({
            ...prev,
            navStack: [...prev.navStack.slice(-10), { appId: null, screenId: 'home' }],
            currentAppId: app.id,
            currentScreenId: app.defaultScreen,
            recentsOpen: false,
            lastActionNote: `Tapped ${app.name} icon on Home Screen`,
          }));
          return { output: `Tapped "${app.name}" on Home Screen and launched app.${suffix}` };
        }
      }

      if (!node) {
        updateDevice((prev) => ({
          ...prev,
          lastActionNote: `Tapped "${targetText}" in ${screen.title}`,
        }));
        return {
          output: `Performed approved tap on "${targetText}" in ${screen.title}.${suffix}`,
        };
      }

      // Handle built-in interactive Settings toggles/buttons cleanly
      updateDevice((prev) => {
        const nextSettings = { ...prev.phoneSettings };
        if (node.id === 'wifi_toggle') nextSettings.wifi = !nextSettings.wifi;
        if (node.id === 'hotspot_toggle') nextSettings.hotspot = !nextSettings.hotspot;
        if (node.id === 'airplane_toggle') nextSettings.airplaneMode = !nextSettings.airplaneMode;
        if (node.id === 'bt_toggle') nextSettings.bluetooth = !nextSettings.bluetooth;
        if (node.id === 'brightness_low') nextSettings.brightnessPct = 25;
        if (node.id === 'brightness_high') nextSettings.brightnessPct = 85;
        if (node.id === 'rotate_toggle') nextSettings.autoRotate = !nextSettings.autoRotate;
        if (node.id === 'dnd_toggle') nextSettings.doNotDisturb = !nextSettings.doNotDisturb;
        if (node.id === 'mute_ring') nextSettings.ringVolumePct = 0;
        if (node.id === 'saver_toggle') nextSettings.batterySaver = !nextSettings.batterySaver;

        return {
          ...prev,
          phoneSettings: nextSettings,
          navStack: node.nextScreen
            ? [...prev.navStack.slice(-10), { appId: prev.currentAppId, screenId: prev.currentScreenId }]
            : prev.navStack,
          currentScreenId: node.nextScreen ?? prev.currentScreenId,
          lastActionNote: `Tapped "${node.label}" in ${screen.title}`,
        };
      });

      return {
        output: `Approved tap executed on "${node.label}"${node.nextScreen ? ` → opened "${node.nextScreen}" screen` : ''}.${suffix}`,
      };
    }

    case 'type_text': {
      const fieldLabel = String(args.fieldLabel ?? step.target ?? '').trim();
      const text = String(args.text ?? '').trim();
      const screen = getCurrentScreen(currentDevice);
      const q = fieldLabel.toLowerCase();
      const node =
        screen.nodes.find(
          (n) =>
            n.role === 'input' &&
            (n.label.toLowerCase().includes(q) || n.id.toLowerCase().includes(q)),
        ) ?? screen.nodes.find((n) => n.role === 'input');

      const nodeId = node?.id ?? 'generic_input';
      const key = `${currentDevice.currentAppId ?? 'home'}:${currentDevice.currentScreenId}:${nodeId}`;
      updateDevice((prev) => ({
        ...prev,
        fieldValues: { ...prev.fieldValues, [key]: text },
        lastActionNote: `Typed "${text}" into ${node?.label || fieldLabel || 'active input'}`,
      }));
      return {
        output: `Entered "${text}" into ${node?.label || fieldLabel || 'input field'}.${suffix}`,
      };
    }

    case 'scroll_screen': {
      const dir = String(args.direction ?? 'down').toLowerCase() === 'up' ? 'up' : 'down';
      updateDevice((prev) => ({
        ...prev,
        scrollPosition: dir === 'down' ? Math.min(100, prev.scrollPosition + 35) : Math.max(0, prev.scrollPosition - 35),
        lastActionNote: `Scrolled ${dir} on active screen`,
      }));
      return { output: `Scrolled ${dir} on the active Android screen.${suffix}` };
    }

    case 'press_back': {
      updateDevice((prev) => {
        if (prev.recentsOpen) {
          return { ...prev, recentsOpen: false, lastActionNote: 'Closed Recent Apps' };
        }
        const stack = [...prev.navStack];
        const previous = stack.pop();
        if (!previous) {
          return {
            ...prev,
            currentAppId: null,
            currentScreenId: 'home',
            lastActionNote: 'Navigated back to Home Screen',
          };
        }
        return {
          ...prev,
          navStack: stack,
          currentAppId: previous.appId,
          currentScreenId: previous.screenId,
          lastActionNote: 'Pressed Android Back',
        };
      });
      return { output: `Pressed Android Back button.${suffix}` };
    }

    case 'press_home': {
      updateDevice((prev) => ({
        ...prev,
        navStack:
          prev.currentAppId !== null
            ? [...prev.navStack.slice(-10), { appId: prev.currentAppId, screenId: prev.currentScreenId }]
            : prev.navStack,
        currentAppId: null,
        currentScreenId: 'home',
        recentsOpen: false,
        lastActionNote: 'Returned to Android Home Screen',
      }));
      return { output: `Returned to Android Home Screen.${suffix}` };
    }

    case 'open_recents': {
      updateDevice((prev) => ({
        ...prev,
        recentsOpen: true,
        lastActionNote: 'Opened Android Recent Apps switcher',
      }));
      return { output: `Opened Recent Apps overview.${suffix}` };
    }

    case 'read_notifications': {
      const filterApp = typeof args.filterApp === 'string' ? args.filterApp.trim().toLowerCase() : '';
      const unreadOnly = Boolean(args.unreadOnly);
      const list = currentDevice.notifications.filter((n) => {
        if (unreadOnly && n.read) return false;
        if (filterApp && !n.appName.toLowerCase().includes(filterApp) && !n.appId.includes(filterApp)) {
          return false;
        }
        return true;
      });

      if (list.length === 0) {
        return { output: `No matching Android notifications found.${suffix}` };
      }

      const ids = new Set(list.map((n) => n.id));
      updateDevice((prev) => ({
        ...prev,
        notifications: prev.notifications.map((n) => (ids.has(n.id) ? { ...n, read: true } : n)),
        lastActionNote: `Read ${list.length} Android notification(s)`,
      }));

      const summary = list
        .map((n) => `[${n.appName} · ${n.timestamp}] ${n.sender}: ${n.title} — ${n.body}`)
        .join('\n');
      return { output: `Read ${list.length} notification(s):\n${summary}${suffix}` };
    }

    case 'dismiss_notification': {
      const q = String(args.query ?? step.target ?? '').trim().toLowerCase();
      if (q === 'all' || !q) {
        const count = currentDevice.notifications.length;
        updateDevice((prev) => ({
          ...prev,
          notifications: [],
          lastActionNote: `Cleared ${count} notifications`,
        }));
        return { output: `Dismissed all ${count} notifications.${suffix}` };
      }
      const match = currentDevice.notifications.find(
        (n) =>
          n.sender.toLowerCase().includes(q) ||
          n.appName.toLowerCase().includes(q) ||
          n.title.toLowerCase().includes(q) ||
          n.body.toLowerCase().includes(q),
      );
      if (!match) {
        return { output: `No notification matched "${q}".` };
      }
      updateDevice((prev) => ({
        ...prev,
        notifications: prev.notifications.filter((n) => n.id !== match.id),
        lastActionNote: `Dismissed ${match.appName} notification from ${match.sender}`,
      }));
      return { output: `Dismissed notification from ${match.sender} (${match.appName}).${suffix}` };
    }

    case 'reply_notification': {
      const q = String(args.query ?? step.target ?? '').trim().toLowerCase();
      const replyText = String(args.replyText ?? args.text ?? '').trim();
      const match =
        currentDevice.notifications.find(
          (n) =>
            n.canReply &&
            (n.sender.toLowerCase().includes(q) ||
              n.appName.toLowerCase().includes(q) ||
              n.title.toLowerCase().includes(q)),
        ) ?? currentDevice.notifications.find((n) => n.canReply);

      if (!match) {
        throw new Error(`No replyable notification matched "${q}".`);
      }
      updateDevice((prev) => ({
        ...prev,
        notifications: prev.notifications.map((n) =>
          n.id === match.id ? { ...n, read: true, repliedText: replyText } : n,
        ),
        lastActionNote: `Replied to ${match.sender} on ${match.appName}`,
      }));
      return {
        output: `Sent approved inline reply to ${match.sender} (${match.appName}): "${replyText}".${suffix}`,
      };
    }

    case 'set_phone_setting': {
      const settingKey = String(args.setting ?? '').trim() as keyof AndroidPhoneSettings;
      const numericKeys = new Set<keyof AndroidPhoneSettings>([
        'brightnessPct',
        'mediaVolumePct',
        'ringVolumePct',
        'screenTimeoutSec',
      ]);
      const booleanKeys = new Set<keyof AndroidPhoneSettings>([
        'wifi',
        'bluetooth',
        'doNotDisturb',
        'airplaneMode',
        'flashlight',
        'locationGps',
        'batterySaver',
        'autoRotate',
        'hotspot',
      ]);

      if (numericKeys.has(settingKey)) {
        const parsedFromText = Number(
          (`${step.target} ${step.reasoning}`.match(/(\d{1,3})\s*(?:%|percent|sec|s\b)?/i) ?? [])[1],
        );
        const rawNum =
          typeof args.numValue === 'number' && Number.isFinite(args.numValue)
            ? args.numValue
            : Number.isFinite(parsedFromText)
              ? parsedFromText
              : 50;
        if (settingKey === 'screenTimeoutSec') {
          const allowed = [15, 30, 60, 120, 300] as const;
          const nearest = allowed.reduce((a, b) =>
            Math.abs(b - rawNum) < Math.abs(a - rawNum) ? b : a,
          );
          updateDevice((prev) => ({
            ...prev,
            phoneSettings: { ...prev.phoneSettings, screenTimeoutSec: nearest },
            lastActionNote: `Set Screen Timeout to ${nearest}s`,
          }));
          return { output: `Updated Screen Timeout to ${nearest} seconds.${suffix}` };
        }
        const pct = Math.max(0, Math.min(100, Math.round(rawNum)));
        updateDevice((prev) => ({
          ...prev,
          phoneSettings: { ...prev.phoneSettings, [settingKey]: pct },
          lastActionNote: `Set ${settingKey} to ${pct}%`,
        }));
        return { output: `Set ${settingKey} to ${pct}%.${suffix}` };
      }

      if (booleanKeys.has(settingKey)) {
        const hint = `${step.target} ${step.reasoning}`.toLowerCase();
        const inferredOff = /\b(off|disable|deactivate|turn off|mute)\b/.test(hint);
        const val = typeof args.boolValue === 'boolean' ? args.boolValue : !inferredOff;
        updateDevice((prev) => {
          const nextSettings: AndroidPhoneSettings = {
            ...prev.phoneSettings,
            [settingKey]: val,
          };
          if (settingKey === 'airplaneMode' && val) {
            nextSettings.wifi = false;
            nextSettings.bluetooth = false;
            nextSettings.hotspot = false;
          }
          return {
            ...prev,
            phoneSettings: nextSettings,
            lastActionNote: `Set ${settingKey} to ${val ? 'ON' : 'OFF'}`,
          };
        });
        return { output: `Set ${settingKey} to ${val ? 'ON' : 'OFF'}.${suffix}` };
      }

      throw new Error(`Unsupported phone setting "${settingKey}".`);
    }

    case 'read_device_status':
    default: {
      const screen = getCurrentScreen(currentDevice);
      const unreadCount = currentDevice.notifications.filter((n) => !n.read).length;
      const ps = currentDevice.phoneSettings;
      return {
        output: `Foreground: ${screen.app?.name ?? 'Home Screen'} · Battery: ${currentDevice.batteryPct}% · Unread Notifications: ${unreadCount} · Wi-Fi ${ps.wifi ? 'ON' : 'OFF'} · Bluetooth ${ps.bluetooth ? 'ON' : 'OFF'} · DND ${ps.doNotDisturb ? 'ON' : 'OFF'} · Brightness ${ps.brightnessPct}% · Media ${ps.mediaVolumePct}%.${suffix}`,
      };
    }
  }
}
