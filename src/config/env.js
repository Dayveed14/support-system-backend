import 'dotenv/config';

const required = ['JWT_SECRET', 'DB_NAME', 'DB_USER', 'ENCRYPTION_KEY'];
for (const key of required) {
  if (!process.env[key]) throw new Error(`Missing required environment variable: ${key}`);
}
if (process.env.JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET must be at least 32 characters long.');
}
if (!/^[0-9a-f]{64}$/i.test(process.env.ENCRYPTION_KEY)) {
  throw new Error('ENCRYPTION_KEY must be 64 hex characters (32 bytes). Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
}

const list = (value, fallback) => (value || fallback).split(',').map((item) => item.trim()).filter(Boolean);

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 4000),
  // Comma-separated list of allowed browser origins
  clientOrigins: list(process.env.CLIENT_ORIGINS || process.env.CLIENT_ORIGIN, 'http://localhost:5173'),
  // Used to build invite links, e.g. https://app.supportdesk.com
  appUrl: (process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, ''),
  // Step 7: when set, <slug>.<PLATFORM_DOMAIN> origins are allowed and resolve to that organization
  platformDomain: process.env.PLATFORM_DOMAIN || '',
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME,
    // TiDB Cloud needs TLS; local XAMPP does not
    ssl: process.env.DB_SSL === 'true' || /tidbcloud\.com$/i.test(process.env.DB_HOST || '')
  ? { minVersion: 'TLSv1.2' }
  : undefined,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    decimalNumbers: true,
    timezone: 'Z',
    dateStrings: false,
  },
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  bcryptSaltRounds: Number(process.env.BCRYPT_SALT_ROUNDS || 12),
  encryptionKey: Buffer.from(process.env.ENCRYPTION_KEY, 'hex'),
  inviteTtlHours: Number(process.env.INVITE_TTL_HOURS || 72),
};
