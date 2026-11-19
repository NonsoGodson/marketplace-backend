// Single source of truth for the platform's cut. Move to a per-category or
// per-seller-tier rate later without touching any of the checkout math that
// consumes this — everything reads through this constant.
export const PLATFORM_COMMISSION_RATE = 0.1; // 10%
