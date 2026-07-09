export type Plan = {
  id: 'starter' | 'professional' | 'enterprise'
  name: string
  tagline: string
  monthly: number // ₹ / month
  yearlyMonthly: number // effective ₹ / month billed yearly
  cattle: string
  popular?: boolean
  features: string[]
}

export const PLANS: Plan[] = [
  {
    id: 'starter',
    name: 'Starter',
    tagline: 'For a single smallholder barn getting online.',
    monthly: 999,
    yearlyMonthly: 799,
    cattle: 'Up to 50 cattle',
    features: [
      'Live dashboard & herd map',
      'Core AI anomaly monitoring',
      'Email health alerts',
      'Daily & weekly reports (PDF)',
      '1 farm · 2 staff seats',
    ],
  },
  {
    id: 'professional',
    name: 'Professional',
    tagline: 'For working dairies that need the vet in the loop.',
    monthly: 2999,
    yearlyMonthly: 2399,
    cattle: 'Up to 300 cattle',
    popular: true,
    features: [
      'Everything in Starter',
      'Advanced FMD prediction timeline',
      'SMS + push + WhatsApp alerts',
      'Veterinarian access & case notes',
      'Interactive Digital Twin',
      'Economic & compliance reports',
    ],
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    tagline: 'For cooperatives, integrators and government.',
    monthly: 9999,
    yearlyMonthly: 8299,
    cattle: 'Unlimited cattle & farms',
    features: [
      'Everything in Professional',
      'Unlimited farms & administrators',
      'REST & streaming API access',
      'Custom-trained AI models',
      'White-label & SSO',
      'Priority 24×7 support + SLA',
    ],
  },
]
