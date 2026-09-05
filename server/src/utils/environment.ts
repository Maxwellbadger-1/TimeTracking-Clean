/**
 * Umgebungsregel für sicherheitsrelevante Ersatzwerte.
 *
 * WARUM EINE POSITIVLISTE UND KEINE PRÜFUNG AUF `production`:
 * Das ältere Muster (`server.ts:70`, SESSION_SECRET) fragt `NODE_ENV === 'production'`.
 * Für den JWT-Schlüssel war genau das die Lücke der Sicherheitsprüfung vom 05.09.2026:
 * Der Green-Server läuft mit `NODE_ENV=staging` (`deploy-staging.yml`), fiel deshalb auf
 * den hartkodierten Entwicklungsschlüssel zurück — und weil die Produktion denselben
 * Rückfallwert benutzte, akzeptierte sie ein auf Green erzeugtes Admin-Token. Zwei
 * HTTP-Requests, keine Angreiferfähigkeit nötig.
 *
 * WARUM NICHT UMGEKEHRT NUR `development|test` ERLAUBEN:
 * Lokal ist `NODE_ENV` gar nicht gesetzt. Der Server lädt kein `dotenv` (keine einzige
 * Fundstelle in `server/src/`), `server/.env.development` wird also nie eingelesen, und
 * `npm run dev` startet `tsx watch src/server.ts` ohne Präfix. Eine Liste ohne den
 * ungesetzten Fall würde die lokale Entwicklung stilllegen.
 *
 * Ergebnis: Ersatzwerte gelten bei *nicht gesetzt*, `development` und `test`. Jeder
 * andere Wert — `production`, `staging` und jeder künftige Umgebungsname — verlangt
 * echte Secrets. Eine neue Umgebung ist damit von sich aus streng statt von sich aus
 * offen.
 *
 * Das Modul importiert bewusst nichts. Es wird aus `jwt.ts`, `seed.ts` und `server.ts`
 * gerufen; jede Abhängigkeit brächte die Gefahr eines Importzyklus über `connection.ts`,
 * das die Datenbank bereits beim Import öffnet.
 */

/** Umgebungen, in denen ein hartkodierter Ersatzwert vertretbar ist. */
const DEVELOPMENT_ENVIRONMENTS = ['development', 'test'] as const;

/**
 * `true`, wenn diese Umgebung echte Secrets verlangt und kein Ersatzwert greifen darf.
 */
export function requiresRealSecrets(): boolean {
  const nodeEnv = process.env.NODE_ENV;

  if (!nodeEnv) {
    return false;
  }

  return !DEVELOPMENT_ENVIRONMENTS.includes(nodeEnv as (typeof DEVELOPMENT_ENVIRONMENTS)[number]);
}

/** Name der laufenden Umgebung für Fehlermeldungen. */
export function describeEnvironment(): string {
  return process.env.NODE_ENV || '(nicht gesetzt)';
}
