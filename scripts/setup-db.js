// Applies database/schema.sql to the database named in .env (safe to re-run).
import fs from 'node:fs/promises';
import mysql from 'mysql2/promise';
import { env } from '../src/config/env.js';

const sql = (await fs.readFile(new URL('../database/schema.sql', import.meta.url), 'utf8'))
  .replace(/^CREATE DATABASE.*$/m, '')
  .replace(/^USE .*$/m, '');

const { host, port, user, password, database, ssl } = env.db;
const connection = await mysql.createConnection({ host, port, user, password, database, ssl, multipleStatements: true });
try {
  await connection.query(sql);
  console.log(`Schema applied to ${env.db.database}.`);
} finally {
  await connection.end();
}
