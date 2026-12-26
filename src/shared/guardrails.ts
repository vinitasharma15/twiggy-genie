import type { Diet, GuardrailCheckResult, VegType } from './types.js';

export const HIGH_VALUE_THRESHOLD_INR = 2000;
export const CONFIRMATION_TTL_MS = 10 * 60 * 1000; // 10 minutes

const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  tree_nut: 'tree_nut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  treenut: 'tree_nut',
  nuts: 'tree_nut',
  cashew: 'tree_nut',
  almond: 'tree_nut',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  cheese: 'dairy',
  paneer: 'dairy',
  butter: 'dairy',
  gluten: 'gluten',
  wheat: 'gluten',
  soy: 'soy',
  soya: 'soy',
  egg: 'egg',
  eggs: 'egg',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
};

export function normalizeDiet(raw?: string | null): Diet {
  const val = (raw ?? 'nonveg').trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (val === 'jain') return 'jain';
  if (val === 'veg' || val === 'vegetarian' || val === 'pureveg') return 'veg';
  if (val === 'eggetarian' || val === 'egg' || val === 'ovovegetarian') return 'eggetarian';
  return 'nonveg';
}

export function normalizeAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[_-]+/g, ' ');
  return (
    ALLERGEN_ALIASES[cleaned] ??
    ALLERGEN_ALIASES[raw.trim().toLowerCase()] ??
    raw.trim().toLowerCase().replace(/\s+/g, '_')
  );
}

export function normalizeAllergens(list?: string[] | null): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item === 'string' && item.trim()) {
      seen.add(normalizeAllergen(item));
    }
  }
  return [...seen];
}

export function checkDietCompliance(
  diet: Diet,
  dishVegType: VegType,
  jainFriendly: boolean
): { ok: boolean; reason?: string } {
  switch (diet) {
    case 'jain':
      if (dishVegType !== 'veg') {
        return {
          ok: false,
          reason: `Violates Jain diet: dish is ${dishVegType}, only Jain-friendly vegetarian dishes are allowed.`,
        };
      }
      if (!jainFriendly) {
        return {
          ok: false,
          reason: 'Violates Jain diet: dish is not marked Jain-friendly (may contain onion, garlic, or root vegetables).',
        };
      }
      return { ok: true };
    case 'veg':
      if (dishVegType !== 'veg') {
        return {
          ok: false,
          reason: `Violates vegetarian diet: dish is ${dishVegType}.`,
        };
      }
      return { ok: true };
    case 'eggetarian':
      if (dishVegType === 'nonveg') {
        return {
          ok: false,
          reason: 'Violates eggetarian diet: dish is non-vegetarian.',
        };
      }
      return { ok: true };
    case 'nonveg':
    default:
      return { ok: true };
  }
}

export function checkAllergenCompliance(
  userAllergens: string[],
  dishAllergens: string[]
): { ok: boolean; matched: string[]; reason?: string } {
  const normalizedUser = new Set(normalizeAllergens(userAllergens));
  if (normalizedUser.size === 0) return { ok: true, matched: [] };
  const normalizedDish = normalizeAllergens(dishAllergens);
  const matched = normalizedDish.filter((a) => normalizedUser.has(a));
  if (matched.length > 0) {
    return {
      ok: false,
      matched,
      reason: `Contains your allergen(s): ${matched.join(', ')}.`,
    };
  }
  return { ok: true, matched: [] };
}

/**
 * Combined server-side guardrail check used in BOTH Commerce API and MCP tools.
 * Never bypassable by prompt instructions.
 */
export function evaluateDishGuardrails(params: {
  userDiet: Diet;
  userAllergens: string[];
  dishVegType: VegType;
  dishJainFriendly: boolean;
  dishAllergens: string[];
  restaurantIsOpen: boolean;
  restaurantName?: string;
}): GuardrailCheckResult {
  const reasons: string[] = [];

  if (!params.restaurantIsOpen) {
    reasons.push(
      `Restaurant ${params.restaurantName ?? ''} is currently closed and cannot accept orders.`.trim()
    );
    return { allowed: false, code: 'RESTAURANT_CLOSED', reasons };
  }

  const allergenCheck = checkAllergenCompliance(params.userAllergens, params.dishAllergens);
  const dietCheck = checkDietCompliance(
    params.userDiet,
    params.dishVegType,
    params.dishJainFriendly
  );

  if (!allergenCheck.ok && allergenCheck.reason) {
    reasons.push(allergenCheck.reason);
  }
  if (!dietCheck.ok && dietCheck.reason) {
    reasons.push(dietCheck.reason);
  }

  if (reasons.length > 0) {
    return {
      allowed: false,
      code: !allergenCheck.ok ? 'ALLERGEN_VIOLATION' : 'DIET_VIOLATION',
      reasons,
    };
  }

  return { allowed: true, reasons: [] };
}
