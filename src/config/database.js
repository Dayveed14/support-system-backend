import mysql from 'mysql2/promise';
import { env } from './env.js';

const pool = mysql.createPool(env.db);

// Every connection works in UTC so SLA due dates compare correctly
pool.on('connection', (connection) => {
  connection.query("SET time_zone = '+00:00'");
});

export async function testDatabaseConnection() {
  let connection;
  try {
    connection = await pool.getConnection();
    await connection.ping();
    console.log('Database connection successful.');
  } finally {
    connection?.release();
  }
}

// Runs fn(connection) inside a transaction and always releases the connection
export async function withTransaction(fn) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await fn(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export default pool;
