// The user owns the truth of their source material and what they approve (docs/agent-contracts.md).
// Strict mode restores source-grounded claim checks as BLOCKs and the person-confirms gate. Off by default.
export const strictClaims = () => process.env.DIALED_STRICT_CLAIMS === '1';
