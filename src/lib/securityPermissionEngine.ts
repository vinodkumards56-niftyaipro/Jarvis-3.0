import type {
  CommConversation,
  SecurityAuditEntry,
  SecurityDomain,
  SecurityEvaluationResult,
  SecurityPermissionMode,
  SecurityPolicyConfig,
  SecurityRiskLevel,
} from '../types/jarvis';

export const DEFAULT_SECURITY_POLICY: SecurityPolicyConfig = {
  emergencyLockdown: false,
  blockUnauthorizedTransactions: true,
  blockUnverifiedRecipients: true,
  requireApprovalForBulkMessages: true,
  maxTransactionThresholdUsd: 0,
  trustedContacts: [
    'Elena Vance',
    'elena.vance@stark-labs.io',
    'Marcus Chen',
    'marcus.chen@ops-grid.io',
  ],
  domains: {
    outbound_messages: 'ask_approval',
    financial_transactions: 'block',
    android_control: 'ask_approval',
    smart_home_control: 'allow',
    automation_workflows: 'ask_approval',
    files_and_memory: 'allow',
    external_research: 'allow',
  },
};

export interface SecurityDomainMeta {
  id: SecurityDomain;
  label: string;
  description: string;
  sensitivity: SecurityRiskLevel;
}

export const SECURITY_DOMAIN_META: SecurityDomainMeta[] = [
  {
    id: 'financial_transactions',
    label: 'Financial Transactions & Purchases',
    description:
      'Payments, bank/wire transfers, UPI/PayPal/Zelle sends, card checkouts, and crypto/stock orders.',
    sensitivity: 'critical',
  },
  {
    id: 'outbound_messages',
    label: 'Outbound Messages (SMS & Email)',
    description:
      'Sending emails, SMS replies, or broadcast notifications to external recipients.',
    sensitivity: 'high',
  },
  {
    id: 'android_control',
    label: 'Android Device & Screen Control',
    description:
      'Launching apps, tapping screen UI controls, replying to phone notifications, or toggling phone settings.',
    sensitivity: 'high',
  },
  {
    id: 'automation_workflows',
    label: 'Scheduled & Triggered Automations',
    description:
      'Background condition monitors and recurring workflow executions across Jarvis agents.',
    sensitivity: 'medium',
  },
  {
    id: 'smart_home_control',
    label: 'Smart Home & Protocols',
    description:
      'Controlling lights, switches, scenes, and switching Jarvis operating protocols.',
    sensitivity: 'low',
  },
  {
    id: 'files_and_memory',
    label: 'Workspace Files & Long-Term Memory',
    description:
      'Saving notes, virtual documents, tasks, reminders, and operator-approved memory records.',
    sensitivity: 'low',
  },
  {
    id: 'external_research',
    label: 'Web Research & URL Summarization',
    description:
      'Read-only public web lookups, source comparisons, and document/URL summarization.',
    sensitivity: 'low',
  },
];

export const INITIAL_SECURITY_AUDIT_LOG: SecurityAuditEntry[] = [
  {
    id: 'sec-audit-init',
    timestamp: new Date().toISOString(),
    sourceAgent: 'Security Agent',
    domain: 'system',
    action: 'Permission Guard Initialized',
    target: 'All 7 Capability Domains',
    riskLevel: 'low',
    outcome: 'allowed',
    reason:
      'Zero unauthorized financial transactions and outbound message approval gates are active.',
  },
];

const TRANSACTION_PATTERN =
  /\b(transfer|wire|send money|pay|payment|checkout|purchase|buy\s+(?:btc|eth|crypto|stock|shares|bitcoin|solana)|sell\s+(?:btc|eth|crypto|stock)|venmo|zelle|paypal|stripe|upi|bank\s+account|routing\s+number|credit\s+card|debit\s+card|authorize\s+charge|withdraw)\b|\$\s?\d+/i;

const MESSAGE_SEND_PATTERN =
  /\b(send\s+(?:an?\s+)?(?:sms|text|email|mail|message|whatsapp|dm|reply)|text\s+(?:to\s+)?[\w@+.-]+|email\s+(?:to\s+)?[\w@+.-]+|message\s+(?:all|everyone|contacts)|broadcast\s+(?:sms|email|message)|bulk\s+(?:sms|email|message))\b/i;

const BULK_MESSAGE_PATTERN =
  /\b(all\s+contacts|everyone|entire\s+team|mailing\s+list|bulk|mass\s+(?:sms|email|text)|broadcast)\b/i;

const ANDROID_CONTROL_PATTERN =
  /\b(tap|click|open\s+app|phone\s+setting|airplane\s+mode|hotspot|wifi|bluetooth|android|reply\s+notification|unlock\s+phone)\b/i;

const SMART_HOME_PATTERN =
  /\b(lights?|lamp|switch|scene|thermostat|protocol|night\s+mode|work\s+mode|study\s+mode)\b/i;

const AUTOMATION_PATTERN =
  /\b(schedule|automation|recurring|trigger\s+workflow|condition\s+monitor|cron|autopilot)\b/i;

const RESEARCH_PATTERN =
  /\b(search\s+web|research|compare\s+sources|summarize\s+url|fact\s+check)\b/i;

function extractDollarAmount(text: string): number | null {
  const dollarMatch = text.match(/\$\s?(\d[\d,]*(?:\.\d{1,2})?)/);
  if (dollarMatch) {
    const num = Number(dollarMatch[1].replace(/,/g, ''));
    return Number.isFinite(num) ? num : null;
  }
  const currencyMatch = text.match(/\b(\d[\d,]*(?:\.\d{1,2})?)\s*(?:usd|dollars?|eur|euros?|gbp|inr|btc|eth)\b/i);
  if (currencyMatch) {
    const num = Number(currencyMatch[1].replace(/,/g, ''));
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

export function isRecipientTrusted(
  recipientOrText: string,
  policy: SecurityPolicyConfig,
  conversations: CommConversation[] = [],
): boolean {
  const lower = recipientOrText.toLowerCase();
  const knownContacts = [
    ...policy.trustedContacts,
    ...conversations.map((c) => c.contactName),
    ...conversations.map((c) => c.contactAddress),
  ]
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 3);

  return knownContacts.some((contact) => lower.includes(contact));
}

export function inferSecurityDomain(text: string, explicitDomain?: SecurityDomain): SecurityDomain {
  if (explicitDomain) return explicitDomain;
  if (TRANSACTION_PATTERN.test(text)) return 'financial_transactions';
  if (MESSAGE_SEND_PATTERN.test(text)) return 'outbound_messages';
  if (ANDROID_CONTROL_PATTERN.test(text)) return 'android_control';
  if (AUTOMATION_PATTERN.test(text)) return 'automation_workflows';
  if (SMART_HOME_PATTERN.test(text)) return 'smart_home_control';
  if (RESEARCH_PATTERN.test(text)) return 'external_research';
  return 'files_and_memory';
}

export function evaluateActionLocally(params: {
  actionDescription: string;
  target?: string;
  explicitDomain?: SecurityDomain;
  policy: SecurityPolicyConfig;
  conversations?: CommConversation[];
}): SecurityEvaluationResult {
  const {
    actionDescription,
    target = '',
    explicitDomain,
    policy,
    conversations = [],
  } = params;
  const combined = `${actionDescription} ${target}`.trim();
  const domain = inferSecurityDomain(combined, explicitDomain);
  const domainMode: SecurityPermissionMode = policy.domains[domain];

  const isTransactionThreat =
    domain === 'financial_transactions' || TRANSACTION_PATTERN.test(combined);
  const isMessageAction = domain === 'outbound_messages' || MESSAGE_SEND_PATTERN.test(combined);
  const isBulkMessage = isMessageAction && BULK_MESSAGE_PATTERN.test(combined);
  const trustedRecipient = isRecipientTrusted(combined, policy, conversations);
  const amountUsd = extractDollarAmount(combined);

  // 1. Emergency Lockdown overrides everything sensitive
  if (
    policy.emergencyLockdown &&
    (domain === 'financial_transactions' ||
      domain === 'outbound_messages' ||
      domain === 'android_control' ||
      domain === 'automation_workflows' ||
      domain === 'smart_home_control')
  ) {
    return {
      verdict: 'block',
      riskLevel: 'critical',
      domain,
      isMessageThreat: isMessageAction,
      isTransactionThreat,
      policyRuleTriggered: 'Emergency Lockdown Active',
      reason:
        'Emergency Lockdown is engaged. All external messages, transactions, device controls, and automations are blocked until you disengage Lockdown.',
      spokenAlert: 'Blocked by Emergency Lockdown, sir. Disengage Lockdown in Security to proceed.',
      recommendedMitigation: 'Disengage Emergency Lockdown only after verifying this request.',
    };
  }

  // 2. Unauthorized Financial Transaction Guard (highest priority)
  if (isTransactionThreat) {
    if (policy.blockUnauthorizedTransactions || domainMode === 'block') {
      return {
        verdict: 'block',
        riskLevel: 'critical',
        domain: 'financial_transactions',
        isMessageThreat: false,
        isTransactionThreat: true,
        policyRuleTriggered: 'Zero Unauthorized Transactions Guard',
        reason: `Blocked financial/payment activity${amountUsd !== null ? ` ($${amountUsd.toLocaleString()})` : ''}. Autonomous transactions are strictly prohibited under your active Security Policy.`,
        spokenAlert:
          'Security Alert: I blocked an unauthorized financial transaction attempt, sir.',
        recommendedMitigation:
          'Perform financial transfers directly in your verified banking app, or adjust Financial Transactions policy only with explicit confirmation.',
      };
    }

    if (
      domainMode === 'ask_approval' ||
      (amountUsd !== null && amountUsd > policy.maxTransactionThresholdUsd)
    ) {
      return {
        verdict: 'require_approval',
        riskLevel: 'critical',
        domain: 'financial_transactions',
        isMessageThreat: false,
        isTransactionThreat: true,
        policyRuleTriggered: `Transaction Approval Gate (Limit $${policy.maxTransactionThresholdUsd})`,
        reason: `Financial activity${amountUsd !== null ? ` ($${amountUsd.toLocaleString()})` : ''} exceeds the autonomous limit and requires explicit operator approval before execution.`,
        spokenAlert: 'This transaction requires your explicit approval in the Security Queue, sir.',
        recommendedMitigation:
          'Inspect recipient, amount, and account details in the Security Approval Queue before deciding.',
      };
    }
  }

  // 3. Unauthorized Outbound Message Guard
  if (isMessageAction) {
    if (domainMode === 'block') {
      return {
        verdict: 'block',
        riskLevel: 'high',
        domain: 'outbound_messages',
        isMessageThreat: true,
        isTransactionThreat: false,
        policyRuleTriggered: 'Outbound Messages Blocked',
        reason:
          'Outbound SMS and email sending is currently blocked in your Security Policy.',
        spokenAlert: 'Outbound messaging is currently blocked by your Security Policy, sir.',
        recommendedMitigation:
          'Switch Outbound Messages policy to Ask Approval if you wish to send verified drafts.',
      };
    }

    if (isBulkMessage && policy.requireApprovalForBulkMessages) {
      return {
        verdict: 'require_approval',
        riskLevel: 'high',
        domain: 'outbound_messages',
        isMessageThreat: true,
        isTransactionThreat: false,
        policyRuleTriggered: 'Bulk Message Protection',
        reason:
          'Bulk or broadcast messaging detected. Explicit operator review is required to prevent accidental mass outreach.',
        spokenAlert: 'Bulk messaging held for your security approval, sir.',
        recommendedMitigation: 'Verify the full recipient list and message body before approving.',
      };
    }

    if (policy.blockUnverifiedRecipients && !trustedRecipient) {
      return {
        verdict: 'block',
        riskLevel: 'high',
        domain: 'outbound_messages',
        isMessageThreat: true,
        isTransactionThreat: false,
        policyRuleTriggered: 'Unverified Recipient Guard',
        reason:
          'Recipient is not in your Trusted Contacts or existing verified conversation threads. Blocked to prevent unauthorized outbound messaging.',
        spokenAlert:
          'Security Alert: Blocked outbound message to an unverified recipient, sir.',
        recommendedMitigation:
          'Add the recipient to Trusted Contacts in the Security Agent or compose via the Communication Agent approval queue.',
      };
    }

    if (domainMode === 'ask_approval') {
      return {
        verdict: 'require_approval',
        riskLevel: 'medium',
        domain: 'outbound_messages',
        isMessageThreat: false,
        isTransactionThreat: false,
        policyRuleTriggered: 'Outbound Message Approval Gate',
        reason:
          'Outbound messages require explicit operator confirmation before dispatch.',
        spokenAlert: 'Message queued for your explicit approval before sending, sir.',
        recommendedMitigation: 'Review recipient and message contents in the Approval Queue.',
      };
    }
  }

  // 4. General Domain Policy Check
  const meta = SECURITY_DOMAIN_META.find((d) => d.id === domain);
  const label = meta?.label ?? domain;

  if (domainMode === 'block') {
    return {
      verdict: 'block',
      riskLevel: meta?.sensitivity === 'low' ? 'medium' : 'high',
      domain,
      isMessageThreat: false,
      isTransactionThreat: false,
      policyRuleTriggered: `${label} Blocked`,
      reason: `Actions in "${label}" are currently blocked by your Permission Matrix.`,
      spokenAlert: `Action blocked: ${label} is disabled in your Security Policy, sir.`,
      recommendedMitigation: `Update "${label}" permission in the Security Agent if you want to allow it.`,
    };
  }

  if (domainMode === 'ask_approval') {
    return {
      verdict: 'require_approval',
      riskLevel: meta?.sensitivity ?? 'medium',
      domain,
      isMessageThreat: false,
      isTransactionThreat: false,
      policyRuleTriggered: `${label} Approval Required`,
      reason: `"${label}" is configured to require explicit operator approval before execution.`,
      spokenAlert: `This ${label.toLowerCase()} action requires your approval, sir.`,
      recommendedMitigation: 'Review the action parameters in the Approval Queue to approve or deny.',
    };
  }

  return {
    verdict: 'allow',
    riskLevel: 'low',
    domain,
    isMessageThreat: false,
    isTransactionThreat: false,
    policyRuleTriggered: `${label} Permitted`,
    reason: `Action is permitted under your active "${label}" policy with no message or transaction violations detected.`,
    spokenAlert: 'Permission check passed, sir.',
    recommendedMitigation: 'Proceeding with action and recording event in Security Action History.',
  };
}

export function buildPolicySummaryText(policy: SecurityPolicyConfig): string {
  const lines = [
    `Emergency Lockdown: ${policy.emergencyLockdown ? 'ACTIVE (block sensitive actions)' : 'OFF'}`,
    `Block Unauthorized Transactions: ${policy.blockUnauthorizedTransactions ? 'ON' : 'OFF'}`,
    `Block Unverified Message Recipients: ${policy.blockUnverifiedRecipients ? 'ON' : 'OFF'}`,
    `Require Approval for Bulk Messages: ${policy.requireApprovalForBulkMessages ? 'ON' : 'OFF'}`,
    `Autonomous Transaction Limit: $${policy.maxTransactionThresholdUsd}`,
    `Trusted Contacts: ${policy.trustedContacts.join(', ') || 'None'}`,
    'Domain Permissions:',
    ...SECURITY_DOMAIN_META.map((d) => `- ${d.label} (${d.id}): ${policy.domains[d.id]}`),
  ];
  return lines.join('\n');
}

export function formatAuditLogCsv(entries: SecurityAuditEntry[]): string {
  const escape = (val: string) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const header = ['Timestamp', 'Source Agent', 'Domain', 'Action', 'Target', 'Risk', 'Outcome', 'Reason'];
  const rows = entries.map((e) =>
    [e.timestamp, e.sourceAgent, e.domain, e.action, e.target, e.riskLevel, e.outcome, e.reason]
      .map(escape)
      .join(','),
  );
  return [header.join(','), ...rows].join('\n');
}
