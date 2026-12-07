// The suite was written for strict claim checks and the confirm gate; policy.test.ts covers the default (loose) mode.
process.env.DIALED_STRICT_CLAIMS = '1';

// Pin the sample kit so a developer's installed brand kit (./brand-kit/<name>/) cannot
// become DEFAULT_KIT_DIR and silently break tests written against the sample fixtures.
if (!process.env.DIALED_KIT && !process.env.DIALED_BRAND_KITS_DIR) process.env.DIALED_KIT = 'sample';
