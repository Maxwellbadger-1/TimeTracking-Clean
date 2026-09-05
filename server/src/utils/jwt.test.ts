/**
 * Regressionstest zu Vuln 1 der Sicherheitsprüfung vom 05.09.2026.
 *
 * Der Befund: `jwt.ts` trug bis dahin `process.env.JWT_SECRET ||
 * 'dev-jwt-secret-change-in-production'`. Weder Produktion noch Green hatten
 * `JWT_SECRET` gesetzt, beide signierten also mit demselben bekannten Wert — und weil
 * Green ohne `DATABASE_PATH` auf einer frisch geseedeten `development.db` mit dem Admin
 * `admin`/`admin123` lief, akzeptierte die Produktion ein dort erzeugtes Admin-Token.
 *
 * Der Riegel prüft bewusst NICHT auf `NODE_ENV === 'production'`: Green läuft mit
 * `staging` und wäre damit weiterhin offen. Die Fälle unten halten genau diese
 * Unterscheidung fest.
 *
 * `vi.resetModules()` vor jedem Import ist zwingend — sonst behielte der Modulzwischen-
 * speicher den Schlüssel des vorherigen Falls.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { SessionUser } from '../types/index.js';

const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
const ORIGINAL_JWT_SECRET = process.env.JWT_SECRET;

const TEST_USER: SessionUser = {
  id: 42,
  username: 'pruefnutzer',
  email: 'pruefnutzer@example.invalid',
  firstName: 'Pruef',
  lastName: 'Nutzer',
  role: 'employee',
  weeklyHours: 40,
  vacationDaysPerYear: 30,
  hireDate: '2026-01-01',
  privacyConsentAt: null,
};

async function loadJwtModule() {
  vi.resetModules();
  return import('./jwt.js');
}

beforeEach(() => {
  delete process.env.NODE_ENV;
  delete process.env.JWT_SECRET;
});

afterEach(() => {
  if (ORIGINAL_NODE_ENV === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = ORIGINAL_NODE_ENV;
  }

  if (ORIGINAL_JWT_SECRET === undefined) {
    delete process.env.JWT_SECRET;
  } else {
    process.env.JWT_SECRET = ORIGINAL_JWT_SECRET;
  }
});

describe('resolveJwtSecret — Umgebungsriegel (Vuln 1, 05.09.2026)', () => {
  it('verweigert die Ausstellung in Produktion ohne JWT_SECRET', async () => {
    process.env.NODE_ENV = 'production';
    const { generateToken } = await loadJwtModule();

    expect(() => generateToken(TEST_USER)).toThrow(/JWT_SECRET/);
  });

  it('verweigert die Ausstellung auch in staging — der eigentliche Befund', async () => {
    // Kern der Regression: Ein Riegel auf NODE_ENV === 'production' liesse genau diesen
    // Fall offen. Green laeuft mit staging (deploy-staging.yml).
    process.env.NODE_ENV = 'staging';
    const { generateToken } = await loadJwtModule();

    expect(() => generateToken(TEST_USER)).toThrow(/JWT_SECRET/);
  });

  it('verweigert die Ausstellung in jeder unbekannten Umgebung', async () => {
    // Eine neue Umgebung ist von sich aus streng, nicht von sich aus offen.
    process.env.NODE_ENV = 'preview';
    const { generateToken } = await loadJwtModule();

    expect(() => generateToken(TEST_USER)).toThrow(/JWT_SECRET/);
  });

  it('meldet den Konfigurationsfehler auch bei der Pruefung, statt ihn als "Token ungueltig" zu verschlucken', async () => {
    // verifyToken() faengt jeden Fehler und liefert null. Liefe resolveJwtSecret() im
    // try, waere ein fehlendes Secret von einem abgelaufenen Token nicht zu unterscheiden.
    process.env.NODE_ENV = 'production';
    const { verifyToken } = await loadJwtModule();

    expect(() => verifyToken('beliebiger.token.wert')).toThrow(/JWT_SECRET/);
  });

  it('laesst den Ersatzwert zu, wenn NODE_ENV nicht gesetzt ist', async () => {
    // Lokal ist NODE_ENV nicht gesetzt: der Server laedt kein dotenv, .env.development
    // wird nie eingelesen. Ohne diesen Fall stuende die Entwicklung still.
    const { generateToken, verifyToken } = await loadJwtModule();

    const token = generateToken(TEST_USER);
    expect(verifyToken(token)?.userId).toBe(42);
  });

  it('laesst den Ersatzwert in development und test zu', async () => {
    for (const env of ['development', 'test']) {
      process.env.NODE_ENV = env;
      const { generateToken, verifyToken } = await loadJwtModule();

      const token = generateToken(TEST_USER);
      expect(verifyToken(token)?.username, `NODE_ENV=${env}`).toBe('pruefnutzer');
    }
  });

  it('nutzt in Produktion das gesetzte JWT_SECRET', async () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'a'.repeat(64);
    const { generateToken, verifyToken } = await loadJwtModule();

    const token = generateToken(TEST_USER);
    expect(verifyToken(token)?.userId).toBe(42);
  });

  it('weist ein Token zurueck, das mit einem anderen Secret erzeugt wurde', async () => {
    // Die Kette Green -> Produktion in einem Test: zwei Instanzen, zwei Secrets. Genau
    // das leisten die getrennten .env-Dateien der beiden Verzeichnisse.
    process.env.NODE_ENV = 'staging';
    process.env.JWT_SECRET = 'g'.repeat(64);
    const green = await loadJwtModule();
    const tokenAusGreen = green.generateToken({ ...TEST_USER, role: 'admin' });

    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'p'.repeat(64);
    const produktion = await loadJwtModule();

    expect(produktion.verifyToken(tokenAusGreen)).toBeNull();
  });

  it('traegt den hartkodierten Ersatzwert von vor dem Fix nicht mehr', async () => {
    const { generateToken, verifyToken } = await loadJwtModule();
    const token = generateToken(TEST_USER);

    process.env.JWT_SECRET = 'dev-jwt-secret-change-in-production';
    const mitAltemWert = await loadJwtModule();

    expect(mitAltemWert.verifyToken(token)).toBeNull();
  });
});
