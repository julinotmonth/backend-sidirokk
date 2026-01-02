/**
 * Diseases Controller
 * Handles disease-related operations
 */

import { validationResult } from 'express-validator';
import db from '../config/database.js';
import { getPagination, formatPaginationResponse, safeJsonParse } from '../utils/helpers.js';
import { validationErrorHandler } from '../middleware/errorHandler.js';

/**
 * Get all diseases
 * GET /api/diseases
 */
export const getDiseases = (req, res) => {
  try {
    const { severity, search, page = 1, limit = 20 } = req.query;
    const { offset, limit: limitNum, page: pageNum } = getPagination(page, limit);

    let query = 'SELECT * FROM diseases WHERE 1=1';
    let countQuery = 'SELECT COUNT(*) as total FROM diseases WHERE 1=1';
    const params = [];

    if (severity) {
      query += ' AND severity = ?';
      countQuery += ' AND severity = ?';
      params.push(severity);
    }

    if (search) {
      query += ' AND (name LIKE ? OR description LIKE ? OR code LIKE ?)';
      countQuery += ' AND (name LIKE ? OR description LIKE ? OR code LIKE ?)';
      const searchTerm = `%${search}%`;
      params.push(searchTerm, searchTerm, searchTerm);
    }

    const { total } = db.prepare(countQuery).get(...params);

    query += ' ORDER BY code ASC LIMIT ? OFFSET ?';
    const diseases = db.prepare(query).all(...params, limitNum, offset);

    // Parse JSON fields
    const parsedDiseases = diseases.map(d => ({
      ...d,
      prevention: safeJsonParse(d.prevention, []),
      treatment: safeJsonParse(d.treatment, []),
      statistics: safeJsonParse(d.statistics, {})
    }));

    res.json({
      success: true,
      ...formatPaginationResponse(parsedDiseases, total, pageNum, limitNum)
    });
  } catch (error) {
    console.error('Get diseases error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat mengambil data penyakit'
    });
  }
};

/**
 * Get disease by ID
 * GET /api/diseases/:id
 */
export const getDiseaseById = (req, res) => {
  try {
    const { id } = req.params;

    const disease = db.prepare('SELECT * FROM diseases WHERE id = ?').get(id);

    if (!disease) {
      return res.status(404).json({
        success: false,
        message: 'Penyakit tidak ditemukan'
      });
    }

    // Get associated symptoms
    const symptoms = db.prepare(`
      SELECT s.*, ds.is_main_symptom 
      FROM symptoms s
      JOIN disease_symptoms ds ON s.id = ds.symptom_id
      WHERE ds.disease_id = ?
      ORDER BY ds.is_main_symptom DESC, s.code ASC
    `).all(id);

    // Get rules for this disease
    const rules = db.prepare(`
      SELECT r.*, s.name as symptom_name, s.code as symptom_code
      FROM rules r
      JOIN symptoms s ON r.symptom_id = s.id
      WHERE r.disease_id = ?
    `).all(id);

    res.json({
      success: true,
      data: {
        ...disease,
        prevention: safeJsonParse(disease.prevention, []),
        treatment: safeJsonParse(disease.treatment, []),
        statistics: safeJsonParse(disease.statistics, {}),
        symptoms,
        rules
      }
    });
  } catch (error) {
    console.error('Get disease error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat mengambil data penyakit'
    });
  }
};

/**
 * Create new disease (Admin only)
 * POST /api/diseases
 */
export const createDisease = (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: validationErrorHandler(errors)
      });
    }

    const { code, name, description, probability, severity, prevention, treatment, statistics, image, symptoms } = req.body;

    // Check if code already exists
    const existing = db.prepare('SELECT id FROM diseases WHERE code = ?').get(code);
    if (existing) {
      return res.status(400).json({
        success: false,
        message: 'Kode penyakit sudah digunakan'
      });
    }

    const id = code;
    
    // Insert disease - handle undefined values
    db.prepare(`
      INSERT INTO diseases (id, code, name, description, probability, severity, prevention, treatment, statistics, image)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, 
      code, 
      name, 
      description || '', 
      probability || 0.5, 
      severity || 'moderate',
      JSON.stringify(prevention || []),
      JSON.stringify(treatment || []),
      JSON.stringify(statistics || {}),
      image || null
    );

    // Add symptom relationships if provided
    if (symptoms && symptoms.length > 0) {
      const insertDS = db.prepare(`
        INSERT OR IGNORE INTO disease_symptoms (disease_id, symptom_id, is_main_symptom)
        VALUES (?, ?, ?)
      `);
      
      for (const sym of symptoms) {
        insertDS.run(id, sym.id, sym.isMain ? 1 : 0);
      }
    }

    const disease = db.prepare('SELECT * FROM diseases WHERE id = ?').get(id);

    res.status(201).json({
      success: true,
      message: 'Penyakit berhasil ditambahkan',
      data: {
        ...disease,
        prevention: safeJsonParse(disease.prevention, []),
        treatment: safeJsonParse(disease.treatment, []),
        statistics: safeJsonParse(disease.statistics, {})
      }
    });
  } catch (error) {
    console.error('Create disease error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat menambahkan penyakit'
    });
  }
};

/**
 * Update disease (Admin only)
 * PUT /api/diseases/:id
 */
export const updateDisease = (req, res) => {
  try {
    const { id } = req.params;
    const { code, name, description, probability, severity, prevention, treatment, statistics, image, symptoms } = req.body;

    const existing = db.prepare('SELECT id FROM diseases WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Penyakit tidak ditemukan'
      });
    }

    if (code) {
      const codeConflict = db.prepare('SELECT id FROM diseases WHERE code = ? AND id != ?').get(code, id);
      if (codeConflict) {
        return res.status(400).json({
          success: false,
          message: 'Kode penyakit sudah digunakan'
        });
      }
    }

    db.prepare(`
      UPDATE diseases 
      SET code = COALESCE(?, code),
          name = COALESCE(?, name),
          description = COALESCE(?, description),
          probability = COALESCE(?, probability),
          severity = COALESCE(?, severity),
          prevention = COALESCE(?, prevention),
          treatment = COALESCE(?, treatment),
          statistics = COALESCE(?, statistics),
          image = COALESCE(?, image),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      code || null, 
      name || null, 
      description || null, 
      probability !== undefined ? probability : null, 
      severity || null,
      prevention ? JSON.stringify(prevention) : null,
      treatment ? JSON.stringify(treatment) : null,
      statistics ? JSON.stringify(statistics) : null,
      image || null, 
      id
    );

    // Update symptom relationships if provided
    if (symptoms) {
      // Remove existing relationships
      db.prepare('DELETE FROM disease_symptoms WHERE disease_id = ?').run(id);
      
      // Add new relationships
      const insertDS = db.prepare(`
        INSERT INTO disease_symptoms (disease_id, symptom_id, is_main_symptom)
        VALUES (?, ?, ?)
      `);
      
      for (const sym of symptoms) {
        insertDS.run(id, sym.id, sym.isMain ? 1 : 0);
      }
    }

    const disease = db.prepare('SELECT * FROM diseases WHERE id = ?').get(id);

    res.json({
      success: true,
      message: 'Penyakit berhasil diperbarui',
      data: {
        ...disease,
        prevention: safeJsonParse(disease.prevention, []),
        treatment: safeJsonParse(disease.treatment, []),
        statistics: safeJsonParse(disease.statistics, {})
      }
    });
  } catch (error) {
    console.error('Update disease error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat memperbarui penyakit'
    });
  }
};

/**
 * Delete disease (Admin only)
 * DELETE /api/diseases/:id
 */
export const deleteDisease = (req, res) => {
  try {
    const { id } = req.params;

    const existing = db.prepare('SELECT id FROM diseases WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Penyakit tidak ditemukan'
      });
    }

    db.prepare('DELETE FROM diseases WHERE id = ?').run(id);

    res.json({
      success: true,
      message: 'Penyakit berhasil dihapus'
    });
  } catch (error) {
    console.error('Delete disease error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat menghapus penyakit'
    });
  }
};

export default {
  getDiseases,
  getDiseaseById,
  createDisease,
  updateDisease,
  deleteDisease
};