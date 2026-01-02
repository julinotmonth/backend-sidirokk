/**
 * Symptoms Controller
 * Handles symptom-related operations
 */

import { validationResult } from 'express-validator';
import db from '../config/database.js';
import { getPagination, formatPaginationResponse } from '../utils/helpers.js';
import { validationErrorHandler } from '../middleware/errorHandler.js';

/**
 * Get all symptoms
 * GET /api/symptoms
 */
export const getSymptoms = (req, res) => {
  try {
    const { category, search, page = 1, limit = 50 } = req.query;
    const { offset, limit: limitNum, page: pageNum } = getPagination(page, limit);

    let query = 'SELECT * FROM symptoms WHERE 1=1';
    let countQuery = 'SELECT COUNT(*) as total FROM symptoms WHERE 1=1';
    const params = [];

    if (category && category !== 'all') {
      query += ' AND category = ?';
      countQuery += ' AND category = ?';
      params.push(category);
    }

    if (search) {
      query += ' AND (name LIKE ? OR description LIKE ? OR code LIKE ?)';
      countQuery += ' AND (name LIKE ? OR description LIKE ? OR code LIKE ?)';
      const searchTerm = `%${search}%`;
      params.push(searchTerm, searchTerm, searchTerm);
    }

    // Get total count
    const { total } = db.prepare(countQuery).get(...params);

    // Get paginated data
    query += ' ORDER BY code ASC LIMIT ? OFFSET ?';
    const symptoms = db.prepare(query).all(...params, limitNum, offset);

    res.json({
      success: true,
      ...formatPaginationResponse(symptoms, total, pageNum, limitNum)
    });
  } catch (error) {
    console.error('Get symptoms error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat mengambil data gejala'
    });
  }
};

/**
 * Get symptom by ID
 * GET /api/symptoms/:id
 */
export const getSymptomById = (req, res) => {
  try {
    const { id } = req.params;

    const symptom = db.prepare('SELECT * FROM symptoms WHERE id = ?').get(id);

    if (!symptom) {
      return res.status(404).json({
        success: false,
        message: 'Gejala tidak ditemukan'
      });
    }

    // Get related diseases
    const relatedDiseases = db.prepare(`
      SELECT d.* FROM diseases d
      JOIN disease_symptoms ds ON d.id = ds.disease_id
      WHERE ds.symptom_id = ?
    `).all(id);

    res.json({
      success: true,
      data: {
        ...symptom,
        relatedDiseases
      }
    });
  } catch (error) {
    console.error('Get symptom error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat mengambil data gejala'
    });
  }
};

/**
 * Create new symptom (Admin only)
 * POST /api/symptoms
 */
export const createSymptom = (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: validationErrorHandler(errors)
      });
    }

    const { code, name, description, category, mb, md } = req.body;

    // Check if code already exists
    const existing = db.prepare('SELECT id FROM symptoms WHERE code = ?').get(code);
    if (existing) {
      return res.status(400).json({
        success: false,
        message: 'Kode gejala sudah digunakan'
      });
    }

    const id = code;
    db.prepare(`
      INSERT INTO symptoms (id, code, name, description, category, mb, md)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, code, name, description, category, mb || 0.5, md || 0.1);

    const symptom = db.prepare('SELECT * FROM symptoms WHERE id = ?').get(id);

    res.status(201).json({
      success: true,
      message: 'Gejala berhasil ditambahkan',
      data: symptom
    });
  } catch (error) {
    console.error('Create symptom error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat menambahkan gejala'
    });
  }
};

/**
 * Update symptom (Admin only)
 * PUT /api/symptoms/:id
 */
export const updateSymptom = (req, res) => {
  try {
    const { id } = req.params;
    const { code, name, description, category, mb, md } = req.body;

    const existing = db.prepare('SELECT id FROM symptoms WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Gejala tidak ditemukan'
      });
    }

    if (code) {
      const codeConflict = db.prepare('SELECT id FROM symptoms WHERE code = ? AND id != ?').get(code, id);
      if (codeConflict) {
        return res.status(400).json({
          success: false,
          message: 'Kode gejala sudah digunakan'
        });
      }
    }

    db.prepare(`
      UPDATE symptoms 
      SET code = COALESCE(?, code),
          name = COALESCE(?, name),
          description = COALESCE(?, description),
          category = COALESCE(?, category),
          mb = COALESCE(?, mb),
          md = COALESCE(?, md),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(code, name, description, category, mb, md, id);

    const symptom = db.prepare('SELECT * FROM symptoms WHERE id = ?').get(id);

    res.json({
      success: true,
      message: 'Gejala berhasil diperbarui',
      data: symptom
    });
  } catch (error) {
    console.error('Update symptom error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat memperbarui gejala'
    });
  }
};

/**
 * Delete symptom (Admin only)
 * DELETE /api/symptoms/:id
 */
export const deleteSymptom = (req, res) => {
  try {
    const { id } = req.params;

    const existing = db.prepare('SELECT id FROM symptoms WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Gejala tidak ditemukan'
      });
    }

    db.prepare('DELETE FROM symptoms WHERE id = ?').run(id);

    res.json({
      success: true,
      message: 'Gejala berhasil dihapus'
    });
  } catch (error) {
    console.error('Delete symptom error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat menghapus gejala'
    });
  }
};

/**
 * Get symptom categories
 * GET /api/symptoms/categories
 */
export const getCategories = (req, res) => {
  try {
    const categories = [
      { id: 'all', name: 'Semua Gejala', icon: 'List' },
      { id: 'respiratory', name: 'Pernapasan', icon: 'Wind' },
      { id: 'pain', name: 'Nyeri', icon: 'Zap' },
      { id: 'systemic', name: 'Sistemik', icon: 'Activity' },
      { id: 'cardiovascular', name: 'Kardiovaskular', icon: 'Heart' },
      { id: 'neurological', name: 'Neurologis', icon: 'Brain' },
      { id: 'oral', name: 'Mulut & Tenggorokan', icon: 'MessageCircle' },
      { id: 'reproductive', name: 'Reproduksi', icon: 'Shield' }
    ];

    res.json({
      success: true,
      data: categories
    });
  } catch (error) {
    console.error('Get categories error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan'
    });
  }
};

export default {
  getSymptoms,
  getSymptomById,
  createSymptom,
  updateSymptom,
  deleteSymptom,
  getCategories
};