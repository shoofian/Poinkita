import crypto from 'crypto';
import { cookies } from 'next/headers';
import type { UserRole } from '@/lib/store';

export const SESSION_COOKIE_NAME = 'poinkita_session';

export interface SessionPayload {
    userId: string;
    role: UserRole;
    adminId: string;
    exp: number;
}

function getSecret(): string {
    return (
        process.env.SESSION_SECRET ||
        process.env.SUPABASE_SERVICE_ROLE_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
        'poinkita-local-session-secret'
    );
}

function signPayload(payloadB64: string): string {
    return crypto.createHmac('sha256', getSecret()).update(payloadB64).digest('hex');
}

export function createSessionToken(payload: Omit<SessionPayload, 'exp'>): string {
    const fullPayload: SessionPayload = {
        ...payload,
        exp: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days
    };
    const payloadB64 = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
    const sig = signPayload(payloadB64);
    return `${payloadB64}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
    if (!token || !token.includes('.')) return null;
    const [payloadB64, sig] = token.split('.');
    if (!payloadB64 || !sig) return null;

    const expectedSig = signPayload(payloadB64);
    if (sig.length !== expectedSig.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
        return null;
    }

    try {
        const decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as SessionPayload;
        if (!decoded.userId || !decoded.adminId || !decoded.exp || decoded.exp < Date.now()) {
            return null;
        }
        return decoded;
    } catch {
        return null;
    }
}

export async function getServerSession(): Promise<SessionPayload | null> {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    return verifySessionToken(token);
}
