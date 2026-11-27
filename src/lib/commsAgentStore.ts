import type { CommConversation, CommImportance } from '../types/jarvis';

export const INITIAL_COMM_CONVERSATIONS: CommConversation[] = [
  {
    id: 'comm-elena-bom',
    channel: 'email',
    contactName: 'Elena Vance',
    contactAddress: 'elena@orbital-labs.io',
    subject: 'Q4 Hardware Prototype Review — BOM Sign-off Before 4:00 PM',
    unread: true,
    importance: 'urgent',
    importanceReason: 'Same-day 4:00 PM deadline to approve hardware BOM before supplier batch order.',
    lastUpdated: '10:24 AM',
    messages: [
      {
        id: 'm-101',
        sender: 'contact',
        senderName: 'Elena Vance',
        text: 'Hi, we completed the optical sensor bench test this morning. Calibration variance dropped below 0.3% across all units.',
        timestamp: 'Yesterday, 5:12 PM',
      },
      {
        id: 'm-102',
        sender: 'me',
        senderName: 'You',
        text: 'Great progress Elena. Send over the final BOM cost sheet once procurement confirms lead times.',
        timestamp: 'Yesterday, 6:05 PM',
      },
      {
        id: 'm-103',
        sender: 'contact',
        senderName: 'Elena Vance',
        text: 'Procurement confirmed 12-day lead time and unit cost is within budget ($184/unit). Can you confirm final sign-off before 4:00 PM today so we can release the batch order? Also let me know if you want 50 or 75 evaluation units.',
        timestamp: 'Today, 10:24 AM',
      },
    ],
  },
  {
    id: 'comm-marcus-sms',
    channel: 'sms',
    contactName: 'Marcus Chen',
    contactAddress: '+1 (415) 555-0194',
    subject: 'Design Review & Demo Order',
    unread: true,
    importance: 'action_required',
    importanceReason: 'Needs quick confirmation on starting the design review 10 minutes late.',
    lastUpdated: '9:42 AM',
    messages: [
      {
        id: 'm-201',
        sender: 'me',
        senderName: 'You',
        text: 'Hey Marcus, still good for the 11:00 AM HUD walkthrough?',
        timestamp: 'Today, 9:15 AM',
      },
      {
        id: 'm-202',
        sender: 'contact',
        senderName: 'Marcus Chen',
        text: 'Traffic on 101 is backed up — running about 10 mins behind. Want to kick off with the voice lock & Android agent demo first, or wait for me at 11:10?',
        timestamp: 'Today, 9:42 AM',
      },
    ],
  },
  {
    id: 'comm-priya-sms',
    channel: 'sms',
    contactName: 'Priya Sharma',
    contactAddress: '+1 (650) 555-0148',
    subject: 'Airport Pickup & Dinner',
    unread: true,
    importance: 'important',
    importanceReason: 'Personal arrival coordination — arriving at terminal in ~35 minutes.',
    lastUpdated: '10:05 AM',
    messages: [
      {
        id: 'm-301',
        sender: 'contact',
        senderName: 'Priya Sharma',
        text: 'Just landed at SFO Terminal 2! Heading to baggage claim now. Should be at curb pickup door 4 in about 25-30 mins. Still on for Thai food tonight at 7:30?',
        timestamp: 'Today, 10:05 AM',
      },
    ],
  },
  {
    id: 'comm-david-partner',
    channel: 'email',
    contactName: 'David Park',
    contactAddress: 'dpark@meridian-ventures.com',
    subject: 'Follow-up: Jarvis Edge AI Roadmap & Next Week Sync',
    unread: false,
    importance: 'important',
    importanceReason: 'Strategic partner asking for 2 meeting slots next week and Gemma 4 offline demo.',
    lastUpdated: 'Yesterday',
    messages: [
      {
        id: 'm-401',
        sender: 'contact',
        senderName: 'David Park',
        text: 'Really impressed by the offline Gemma 4 E2B demo last week. Our technical partner would love to join a 30-minute deep dive next Tuesday or Wednesday afternoon. Could you share two time slots that work on your end and confirm whether voice-biometric lock can be demonstrated live?',
        timestamp: 'Yesterday, 3:40 PM',
      },
    ],
  },
  {
    id: 'comm-ops-digest',
    channel: 'email',
    contactName: 'Cloud Ops Digest',
    contactAddress: 'ops@acme-cloud.dev',
    subject: 'Weekly Deployment Digest — All Regions Nominal',
    unread: false,
    importance: 'low',
    importanceReason: 'Automated weekly status digest with no pending action items.',
    lastUpdated: '8:15 AM',
    messages: [
      {
        id: 'm-501',
        sender: 'contact',
        senderName: 'Cloud Ops Digest',
        text: 'All 4 production clusters reported 99.98% uptime this week. Zero critical alerts or unpatched CVEs detected. No action required.',
        timestamp: 'Today, 8:15 AM',
      },
    ],
  },
];

const IMPORTANCE_WEIGHT: Record<CommImportance, number> = {
  urgent: 5,
  action_required: 4,
  important: 3,
  normal: 2,
  low: 1,
};

export function sortConversationsByImportance(list: CommConversation[]): CommConversation[] {
  return [...list].sort((a, b) => {
    const diff = IMPORTANCE_WEIGHT[b.importance] - IMPORTANCE_WEIGHT[a.importance];
    if (diff !== 0) return diff;
    return Number(b.unread) - Number(a.unread);
  });
}

export function isImportantConversation(c: CommConversation): boolean {
  return c.importance === 'urgent' || c.importance === 'action_required' || c.importance === 'important';
}

export function formatImportanceLabel(imp: CommImportance): string {
  switch (imp) {
    case 'urgent':
      return 'Urgent';
    case 'action_required':
      return 'Action Required';
    case 'important':
      return 'Important';
    case 'normal':
      return 'Normal';
    case 'low':
      return 'Low Priority';
  }
}

export function formatThreadForPrompt(conv: CommConversation): string {
  const header = `Channel: ${conv.channel.toUpperCase()}\nContact: ${conv.contactName} (${conv.contactAddress})\nSubject: ${conv.subject}`;
  const turns = conv.messages
    .map((m) => `[${m.timestamp}] ${m.senderName}: ${m.text}`)
    .join('\n');
  return `${header}\n\nConversation History:\n${turns}`;
}
