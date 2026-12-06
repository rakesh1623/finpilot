import { isIP } from "node:net";
import { performance } from "node:perf_hooks";

export type Admission = { allowed: true } | { allowed: false; retryAfter: number; saturated?: true };
export type WindowPolicy = { limit: number; windowMs: number; maxKeys: number };

/** First-request fixed windows; denied requests never extend a window. */
export class FixedWindowLimiter {
    private readonly entries = new Map<string, { count: number; expires: number }>();
    private nextSweep = 0;
    constructor(private readonly policy: WindowPolicy, private readonly clock = () => performance.now()) {
        if (![policy.limit, policy.windowMs, policy.maxKeys].every(n => Number.isSafeInteger(n) && n > 0)) {
            throw new Error("Invalid rate-limit policy");
        }
    }
    take(key: string): Admission {
        const now = this.clock();
        if (now >= this.nextSweep) {
            for (const [k, v] of this.entries) if (v.expires <= now) this.entries.delete(k);
            this.nextSweep = now + 10_000;
        }
        let entry = this.entries.get(key);
        if (entry && entry.expires <= now) { this.entries.delete(key); entry = undefined; }
        if (!entry) {
            // Do not evict live counters: eviction would permit limit bypass.
            if (this.entries.size >= this.policy.maxKeys) return { allowed: false, retryAfter: 10, saturated: true };
            entry = { count: 0, expires: now + this.policy.windowMs };
            this.entries.set(key, entry);
        }
        if (entry.count >= this.policy.limit) return { allowed: false, retryAfter: Math.max(1, Math.ceil((entry.expires - now) / 1000)) };
        entry.count++;
        return { allowed: true };
    }
    get size() { return this.entries.size; }
}

/** A lease is held until actual work settles, not just until the socket closes. */
export class WorkGate {
    private total = 0;
    private readonly active = new Map<string, number>();
    constructor(private readonly globalLimit: number, private readonly perKeyLimit: number) {
        if (![globalLimit, perKeyLimit].every(n => Number.isSafeInteger(n) && n > 0)) throw new Error("Invalid concurrency policy");
    }
    acquire(key: string): (() => void) | null {
        const count = this.active.get(key) ?? 0;
        if (this.total >= this.globalLimit || count >= this.perKeyLimit) return null;
        this.total++;
        this.active.set(key, count + 1);
        let released = false;
        return () => {
            if (released) return;
            released = true;
            this.total--;
            const remaining = (this.active.get(key) ?? 1) - 1;
            if (remaining === 0) this.active.delete(key); else this.active.set(key, remaining);
        };
    }
}

/** Canonical IPv4, IPv4-mapped IPv6, and IPv6 /64 (privacy-address rotation). */
export function clientIpKey(input: string | undefined): string {
    const ip = input?.split("%")[0] ?? "";
    if (isIP(ip) === 4) return ip;
    if (isIP(ip) !== 6) return "unknown";
    const canonical = new URL(`http://[${ip}]/`).hostname.slice(1, -1);
    const [left, right] = canonical.split("::");
    const a = left ? left.split(":") : [];
    const b = right ? right.split(":") : [];
    const words = canonical.includes("::") ? [...a, ...Array(8 - a.length - b.length).fill("0"), ...b] : a;
    const n = words.map(w => parseInt(w, 16));
    if (n.slice(0, 5).every(v => v === 0) && n[5] === 0xffff) {
        return `${n[6] >> 8}.${n[6] & 255}.${n[7] >> 8}.${n[7] & 255}`;
    }
    return `${n.slice(0, 4).map(v => v.toString(16)).join(":")}::/64`;
}

/** Only explicit IP addresses/CIDRs; never blindly trust arbitrary forwarding headers. */
export function parseTrustedProxies(value: string | undefined): false | string[] {
    if (!value?.trim()) return false;
    return value.split(",").map(raw => {
        const item = raw.trim();
        const [ip, prefix, ...rest] = item.split("/");
        const family = isIP(ip);
        if (!family || ip.includes("%") || rest.length || (prefix !== undefined && (!/^\d{1,3}$/.test(prefix) || Number(prefix) < 1 || Number(prefix) > (family === 4 ? 32 : 128)))) {
            throw new Error("TRUST_PROXY_CIDRS must contain explicit IP addresses or non-zero CIDR prefixes");
        }
        return item;
    });
}
