/**
 * Rules Controller
 * Handles rule-related operations for Certainty Factor
 */

import { validationResult } from 'express-validator';
import db from '../config/database.js';
import { getPagination, formatPaginationResponse } from '../utils/helpers.js';
import { validationErrorHandler } from '../middleware/errorHandler.js';

/**
 * Get all rules
 * GET /api/rules
 */
export const getRules = (req, res) => {
  try {
    const { diseaseId, symptomId, page = 1, limit = 100 } = req.query;
    const { offset, limit: limitNum, page: pageNum } = getPagination(page, limit);

    let query = `
      SELECT r.*, 
             s.name as symptom_name, s.code as symptom_code,
             d.name as disease_name, d.code as disease_code
      FROM rules r
      JOIN symptoms s ON r.symptom_id = s.id
      JOIN diseases d ON r.disease_id = d.id
      WHERE 1=1
    `;
    let countQuery = 'SELECT COUNT(*) as total FROM rules WHERE 1=1';
    const params = [];

    if (diseaseId) {
      query += ' AND r.disease_id = ?';
      countQuery += ' AND disease_id = ?';
      params.push(diseaseId);
    }

    if (symptomId) {
      query += ' AND r.symptom_id = ?';
      countQuery += ' AND symptom_id = ?';
      params.push(symptomId);
    }

    const { total } = db.prepare(countQuery).get(...params);

    query += ' ORDER BY r.id ASC LIMIT ? OFFSET ?';
    const rules = db.prepare(query).all(...params, limitNum, offset);

    res.json({
      success: true,
      ...formatPaginationResponse(rules, total, pageNum, limitNum)
    });
  } catch (error) {
    console.error('Get rules error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat mengambil data rules'
    });
  }
};

/**
 * Get rule by ID
 * GET /api/rules/:id
 */
export const getRuleById = (req, res) => {
  try {
    const { id } = req.params;

    const rule = db.prepare(`
      SELECT r.*, 
             s.name as symptom_name, s.code as symptom_code,
             d.name as disease_name, d.code as disease_code
      FROM rules r
      JOIN symptoms s ON r.symptom_id = s.id
      JOIN diseases d ON r.disease_id = d.id
      WHERE r.id = ?
    `).get(id);

    if (!rule) {
      return res.status(404).json({
        success: false,
        message: 'Rule tidak ditemukan'
      });
    }

    res.json({
      success: true,
      data: rule
    });
  } catch (error) {
    console.error('Get rule error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat mengambil data rule'
    });
  }
};

/**
 * Create new rule (Admin only)
 * POST /api/rules
 */
export const createRule = (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: validationErrorHandler(errors)
      });
    }

    const { id, symptomId, diseaseId, mb, md, weight } = req.body;

    // Check if rule already exists for this symptom-disease pair
    const existing = db.prepare('SELECT id FROM rules WHERE symptom_id = ? AND disease_id = ?').get(symptomId, diseaseId);
    if (existing) {
      return res.status(400).json({
        success: false,
        message: 'Rule untuk kombinasi gejala dan penyakit ini sudah ada'
      });
    }

    // Verify symptom exists
    const symptom = db.prepare('SELECT id FROM symptoms WHERE id = ?').get(symptomId);
    if (!symptom) {
      return res.status(400).json({
        success: false,
        message: 'Gejala tidak ditemukan'
      });
    }

    // Verify disease exists
    const disease = db.prepare('SELECT id FROM diseases WHERE id = ?').get(diseaseId);
    if (!disease) {
      return res.status(400).json({
        success: false,
        message: 'Penyakit tidak ditemukan'
      });
    }

    // Generate sequential ID (R57, R58, etc.)
    let ruleId = id;
    if (!ruleId) {
      // Get the highest rule number
      const lastRule = db.prepare(`
        SELECT id FROM rules 
        WHERE id LIKE 'R%' 
        ORDER BY CAST(SUBSTR(id, 2) AS INTEGER) DESC 
        LIMIT 1
      `).get();
      
      let nextNum = 1;
      if (lastRule && lastRule.id) {
        const match = lastRule.id.match(/R(\d+)/);
        if (match) {
          nextNum = parseInt(match[1], 10) + 1;
        }
      }
      ruleId = `R${nextNum.toString().padStart(2, '0')}`;
    }
    
    db.prepare(`
      INSERT INTO rules (id, symptom_id, disease_id, mb, md, weight)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(ruleId, symptomId, diseaseId, mb, md, weight || 1.0);

    const rule = db.prepare(`
      SELECT r.*, 
             s.name as symptom_name, s.code as symptom_code,
             d.name as disease_name, d.code as disease_code
      FROM rules r
      JOIN symptoms s ON r.symptom_id = s.id
      JOIN diseases d ON r.disease_id = d.id
      WHERE r.id = ?
    `).get(ruleId);

    res.status(201).json({
      success: true,
      message: 'Rule berhasil ditambahkan',
      data: rule
    });
  } catch (error) {
    console.error('Create rule error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat menambahkan rule'
    });
  }
};

/**
 * Update rule (Admin only)
 * PUT /api/rules/:id
 */
export const updateRule = (req, res) => {
  try {
    const { id } = req.params;
    const { mb, md, weight } = req.body;

    const existing = db.prepare('SELECT id FROM rules WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Rule tidak ditemukan'
      });
    }

    db.prepare(`
      UPDATE rules 
      SET mb = COALESCE(?, mb),
          md = COALESCE(?, md),
          weight = COALESCE(?, weight),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(mb, md, weight, id);

    const rule = db.prepare(`
      SELECT r.*, 
             s.name as symptom_name, s.code as symptom_code,
             d.name as disease_name, d.code as disease_code
      FROM rules r
      JOIN symptoms s ON r.symptom_id = s.id
      JOIN diseases d ON r.disease_id = d.id
      WHERE r.id = ?
    `).get(id);

    res.json({
      success: true,
      message: 'Rule berhasil diperbarui',
      data: rule
    });
  } catch (error) {
    console.error('Update rule error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat memperbarui rule'
    });
  }
};

/**
 * Delete rule (Admin only)
 * DELETE /api/rules/:id
 */
export const deleteRule = (req, res) => {
  try {
    const { id } = req.params;

    const existing = db.prepare('SELECT id FROM rules WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Rule tidak ditemukan'
      });
    }

    db.prepare('DELETE FROM rules WHERE id = ?').run(id);

    res.json({
      success: true,
      message: 'Rule berhasil dihapus'
    });
  } catch (error) {
    console.error('Delete rule error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat menghapus rule'
    });
  }
};

export default {
  getRules,
  getRuleById,
  createRule,
  updateRule,
  deleteRule
};