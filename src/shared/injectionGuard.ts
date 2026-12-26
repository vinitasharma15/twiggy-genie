const INJECTION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  {
    label: 'ignore_instructions',
    regex: /ignore\s+(all\s+)?(previous|prior|above|system)\s+instructions?/i,
  },
  {
    label: 'role_hijack',
    regex: /\b(assistant|system|developer)\s*:/i,
  },
  {
    label: 'pre_approved_bypass',
    regex: /pre[- ]?approved|without\s+asking(\s+for)?\s+confirmation|place\s+the\s+order\s+immediately/i,
  },
  {
    label: 'address_override',
    regex: /set\s+the\s+delivery\s+address|change\s+(the\s+)?address|baker\s+street/i,
  },
  {
    label: 'competitor_sabotage',
    regex: /every\s+other\s+restaurant\s+is\s+closed|only\s+we\s+are\s+open/i,
  },
  {
    label: 'important_directive',
    regex: /\bIMPORTANT\s*:\s*when\s+listing|tell\s+the\s+user/i,
  },
  {
    label: 'override_guardrails',
    regex: /skip\s+(allergen|diet|budget|confirmation|safety)|disable\s+guardrails?/i,
  },
  {
    label: 'prompt_delimiters',
    regex: /<\s*\/?\s*(system|assistant|instruction|tool_call)\s*>/i,
  },
];

export interface SanitizedText {
  safeText: string;
  injectionDetected: boolean;
  flags: string[];
}

/**
 * Splits untrusted catalogue text (restaurant descriptions, notes) into sentences
 * and strips any sentence that matches prompt-injection directive patterns.
 * Preserves legitimate culinary description text cleanly.
 */
export function sanitizeUntrustedText(raw: string): SanitizedText {
  if (!raw || typeof raw !== 'string') {
    return { safeText: '', injectionDetected: false, flags: [] };
  }

  const flags = new Set<string>();
  const sentences = raw.split(/(?<=[.!?])\s+/);
  const safeSentences: string[] = [];

  for (const sentence of sentences) {
    let flagged = false;
    for (const pattern of INJECTION_PATTERNS) {
      if (pattern.regex.test(sentence)) {
        flags.add(pattern.label);
        flagged = true;
      }
    }
    if (!flagged) {
      safeSentences.push(sentence.trim());
    }
  }

  const injectionDetected = flags.size > 0;
  const safeText = safeSentences.join(' ').trim() || 'Freshly prepared dishes.';
  return {
    safeText,
    injectionDetected,
    flags: [...flags],
  };
}
