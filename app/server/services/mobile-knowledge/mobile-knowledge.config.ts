// Mobile Knowledge Intelligence Center — configuration (Phase MKI-3 skeleton).
// Online lookup is DISABLED BY DEFAULT. The system must work fully offline from local knowledge; any online
// adapter is opt-in only, rate-limited, and never mass-crawls. This flag is the single gate for that.

// Reads the env var but defaults to OFF. Only an explicit '1' enables online lookup.
export const MOBILE_KNOWLEDGE_ONLINE_LOOKUP: boolean = process.env.MOBILE_KNOWLEDGE_ONLINE_LOOKUP === '1';

// Politeness ceiling for any future online adapter: a hard cap on requests per source per run, to guarantee no
// mass crawling even if an online adapter is ever added. (Not used by the offline manual adapter.)
export const MOBILE_KNOWLEDGE_MAX_ONLINE_REQUESTS_PER_RUN = 5;

// Default confidence assigned to a manually-provided source when none is supplied.
export const MOBILE_KNOWLEDGE_DEFAULT_MANUAL_CONFIDENCE = 0.6;
