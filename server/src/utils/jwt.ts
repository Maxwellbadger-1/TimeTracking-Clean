import jwt from 'jsonwebtoken';
import type { SessionUser } from '../types/index.js';
import { requiresRealSecrets, describeEnvironment } from './environment.js';

/**
 * JWT Utility Functions
 *
 * Replaces session-based auth with JWT tokens for Tauri compatibility
 */

const JWT_EXPIRY = '24h'; // Token expires after 24 hours

/**
 * Liefert den Signaturschlüssel. Ohne gesetztes `JWT_SECRET` wirft die Ausstellung und
 * die Prüfung mit sprechender Meldung, statt still einen vorhersehbaren
 * Entwicklungsschlüssel zu verwenden — wortgleiches Muster zu
 * `services/workTimeChangeToken.ts:94`.
 *
 * Hier stand bis zur Sicherheitsprüfung vom 05.09.2026 eine Modulkonstante
 * `process.env.JWT_SECRET || 'dev-jwt-secret-change-in-production'` (Vuln 1). Der
 * Ersatzwert stand auch im ausgelieferten `dist/`, und weil weder Produktion noch Green
 * ein `JWT_SECRET` gesetzt hatten, signierten beide Instanzen mit demselben bekannten
 * Schlüssel: Ein auf Green — dort lief der Seed-Admin `admin`/`admin123` — erzeugtes
 * Token wurde von der Produktion angenommen.
 *
 * Als Funktion statt als Modulkonstante, weil eine Konstante den Wert zur Importzeit
 * einfriert: Ein Test, der `process.env.JWT_SECRET` setzt, käme nach dem Import jedes
 * Moduls zu spät, das `jwt.ts` transitiv lädt.
 */
function resolveJwtSecret(): string {
  const configured = process.env.JWT_SECRET;
  if (configured) {
    return configured;
  }

  if (requiresRealSecrets()) {
    throw new Error(
      `JWT_SECRET muss in dieser Umgebung gesetzt sein (NODE_ENV=${describeEnvironment()}), ` +
      'bevor ein Token ausgestellt oder geprüft werden kann.'
    );
  }

  return 'dev-jwt-secret-only-for-development';
}

export interface JWTPayload {
  userId: number;
  username: string;
  email: string;
  firstName: string;
  lastName: string;
  role: 'admin' | 'employee';
  weeklyHours: number;
  vacationDaysPerYear: number;
  hireDate: string;
  privacyConsentAt?: string | null;
}

/**
 * Generate JWT token from user data
 */
export function generateToken(user: SessionUser): string {
  const payload: JWTPayload = {
    userId: user.id,
    username: user.username,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    role: user.role,
    weeklyHours: user.weeklyHours,
    vacationDaysPerYear: user.vacationDaysPerYear,
    hireDate: user.hireDate,
    privacyConsentAt: user.privacyConsentAt,
  };

  return jwt.sign(payload, resolveJwtSecret(), { expiresIn: JWT_EXPIRY });
}

/**
 * Verify and decode JWT token
 */
export function verifyToken(token: string): JWTPayload | null {
  // resolveJwtSecret() läuft VOR dem try — ungefangen, wie in workTimeChangeToken.ts:128.
  // Innerhalb des try würde ein fehlendes JWT_SECRET vom catch zu "Token ungültig"
  // verschluckt: Jeder Anmeldeversuch schlüge fehl, und im Log stünde nichts über die
  // eigentliche Ursache.
  const secret = resolveJwtSecret();

  try {
    const decoded = jwt.verify(token, secret) as JWTPayload;
    return decoded;
  } catch (error) {
    // Token invalid or expired
    return null;
  }
}

/**
 * Extract token from Authorization header
 * Format: "Bearer <token>"
 */
export function extractTokenFromHeader(authHeader: string | undefined): string | null {
  if (!authHeader) return null;

  const parts = authHeader.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer') {
    return null;
  }

  return parts[1];
}
