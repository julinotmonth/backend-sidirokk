/**
 * Database Configuration
 * SQLite connection using sql.js (pure JavaScript SQLite implementation)
 * Provides a synchronous-like API through a singleton pattern
 */

import initSqlJs from 'sql.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const dbPath = process.env.DATABASE_PATH || path.join(__dirname, '../../database.sqlite');

// Singleton state
let db = null;
let isInitialized = false;
let initPromise = null;

/**
 * Save database to file
 */
const saveDatabase = () => {
  if (db) {
    const data = db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(dbPath, buffer);
  }
};

/**
 * Initialize the database (called once at startup)
 */
export const initDatabase = async () => {
  if (isInitialized) return;
  if (initPromise) return initPromise;
  
  initPromise = (async () => {
    const SQL = await initSqlJs();
    
    try {
      if (fs.existsSync(dbPath)) {
        const buffer = fs.readFileSync(dbPath);
        db = new SQL.Database(buffer);
      } else {
        db = new SQL.Database();
      }
      
      db.run('PRAGMA foreign_keys = ON');
      isInitialized = true;
      console.log('✅ Database initialized successfully');
    } catch (error) {
      console.error('Database initialization error:', error);
      db = new SQL.Database();
      isInitialized = true;
    }
  })();
  
  return initPromise;
};

/**
 * Database wrapper providing better-sqlite3 compatible API
 */
const dbWrapper = {
  prepare(sql) {
    if (!isInitialized) {
      throw new Error('Database not initialized. Call initDatabase() first.');
    }
    
    return {
      run(...params) {
        db.run(sql, params);
        saveDatabase();
        return { changes: db.getRowsModified() };
      },
      
      get(...params) {
        const stmt = db.prepare(sql);
        stmt.bind(params);
        if (stmt.step()) {
          const row = stmt.getAsObject();
          stmt.free();
          return row;
        }
        stmt.free();
        return undefined;
      },
      
      all(...params) {
        const results = [];
        const stmt = db.prepare(sql);
        stmt.bind(params);
        while (stmt.step()) {
          results.push(stmt.getAsObject());
        }
        stmt.free();
        return results;
      }
    };
  },
  
  exec(sql) {
    if (!isInitialized) {
      throw new Error('Database not initialized. Call initDatabase() first.');
    }
    db.run(sql);
    saveDatabase();
  },
  
  pragma(pragma) {
    if (!isInitialized) {
      throw new Error('Database not initialized. Call initDatabase() first.');
    }
    db.run(`PRAGMA ${pragma}`);
  },
  
  transaction(fn) {
    return (...args) => {
      db.run('BEGIN TRANSACTION');
      try {
        const result = fn(...args);
        db.run('COMMIT');
        saveDatabase();
        return result;
      } catch (error) {
        db.run('ROLLBACK');
        throw error;
      }
    };
  },
  
  close() {
    if (db) {
      saveDatabase();
      db.close();
      db = null;
      isInitialized = false;
    }
  },
  
  isReady() {
    return isInitialized;
  }
};

export default dbWrapper;
