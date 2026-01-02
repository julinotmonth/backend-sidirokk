/**
 * Database Migration Script
 * Creates all tables for SI-DIROK
 */

import dotenv from 'dotenv';
import db, { initDatabase } from './database.js';

dotenv.config();

const runMigration = async () => {
  console.log('🚀 Starting database migration...');
  
  // Initialize database first
  await initDatabase();

  // Users table
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      username TEXT NOT NULL,
      role TEXT DEFAULT 'user' CHECK(role IN ('user', 'admin')),
      age INTEGER,
      gender TEXT CHECK(gender IN ('male', 'female')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);
  console.log('✅ Users table created');

  // Symptoms table
  db.exec(`
    CREATE TABLE IF NOT EXISTS symptoms (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      category TEXT NOT NULL,
      mb REAL DEFAULT 0.5,
      md REAL DEFAULT 0.1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);
  console.log('✅ Symptoms table created');

  // Diseases table
  db.exec(`
    CREATE TABLE IF NOT EXISTS diseases (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      probability REAL DEFAULT 0.5,
      severity TEXT DEFAULT 'moderate' CHECK(severity IN ('critical', 'high', 'moderate', 'low')),
      prevention TEXT,
      treatment TEXT,
      statistics TEXT,
      image TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);
  console.log('✅ Diseases table created');

  // Disease Symptoms (many-to-many relationship)
  db.exec(`
    CREATE TABLE IF NOT EXISTS disease_symptoms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      disease_id TEXT NOT NULL,
      symptom_id TEXT NOT NULL,
      is_main_symptom INTEGER DEFAULT 0,
      FOREIGN KEY (disease_id) REFERENCES diseases(id) ON DELETE CASCADE,
      FOREIGN KEY (symptom_id) REFERENCES symptoms(id) ON DELETE CASCADE,
      UNIQUE(disease_id, symptom_id)
    )
  `);
  console.log('✅ Disease Symptoms table created');

  // Rules table (for Certainty Factor calculation)
  db.exec(`
    CREATE TABLE IF NOT EXISTS rules (
      id TEXT PRIMARY KEY,
      symptom_id TEXT NOT NULL,
      disease_id TEXT NOT NULL,
      mb REAL NOT NULL,
      md REAL NOT NULL,
      weight REAL DEFAULT 1.0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (symptom_id) REFERENCES symptoms(id) ON DELETE CASCADE,
      FOREIGN KEY (disease_id) REFERENCES diseases(id) ON DELETE CASCADE,
      UNIQUE(symptom_id, disease_id)
    )
  `);
  console.log('✅ Rules table created');

  // Diagnoses table (consultation history)
  db.exec(`
    CREATE TABLE IF NOT EXISTS diagnoses (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_data TEXT NOT NULL,
      selected_symptoms TEXT NOT NULL,
      results TEXT NOT NULL,
      summary TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);
  console.log('✅ Diagnoses table created');

  // Education content table
  db.exec(`
    CREATE TABLE IF NOT EXISTS education (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      category TEXT NOT NULL,
      excerpt TEXT,
      content TEXT NOT NULL,
      image TEXT,
      author TEXT,
      read_time INTEGER DEFAULT 5,
      views INTEGER DEFAULT 0,
      is_featured INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);
  console.log('✅ Education table created');

  // Contact messages table
  db.exec(`
    CREATE TABLE IF NOT EXISTS contact_messages (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      is_read INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);
  console.log('✅ Contact Messages table created');

  // Create indexes
  db.exec(`CREATE INDEX IF NOT EXISTS idx_symptoms_category ON symptoms(category)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_symptoms_code ON symptoms(code)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_diseases_code ON diseases(code)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_diseases_severity ON diseases(severity)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_rules_symptom ON rules(symptom_id)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_rules_disease ON rules(disease_id)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_diagnoses_user ON diagnoses(user_id)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_education_category ON education(category)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_education_slug ON education(slug)`);
  console.log('✅ Indexes created');

  console.log('\n🎉 Database migration completed successfully!');
  
  db.close();
  process.exit(0);
};

runMigration().catch(err => {
  console.error('❌ Migration error:', err);
  process.exit(1);
});