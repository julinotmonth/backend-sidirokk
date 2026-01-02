/**
 * Diagnosis Controller
 * Handles diagnosis operations using Certainty Factor method
 */

import { v4 as uuidv4 } from 'uuid';
import { validationResult } from 'express-validator';
import db from '../config/database.js';
import { 
  diagnose, 
  calculateRiskFactor, 
  adjustDiagnosisWithRisk,
  createDiagnosisSummary 
} from '../utils/certaintyFactor.js';
import { getPagination, formatPaginationResponse, safeJsonParse } from '../utils/helpers.js';
import { validationErrorHandler } from '../middleware/errorHandler.js';

/**
 * Process diagnosis
 * POST /api/diagnosis
 */
export const processDiagnosis = (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        errors: validationErrorHandler(errors)
      });
    }

    const { userData, selectedSymptoms } = req.body;
    const userId = req.user?.id || null;

    if (!selectedSymptoms || selectedSymptoms.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Minimal pilih satu gejala'
      });
    }

    // Get all necessary data from database
    const symptoms = db.prepare('SELECT * FROM symptoms').all();
    const diseases = db.prepare('SELECT * FROM diseases').all();
    const rules = db.prepare('SELECT * FROM rules').all();

    // Parse disease JSON fields
    const parsedDiseases = diseases.map(d => ({
      ...d,
      prevention: safeJsonParse(d.prevention, []),
      treatment: safeJsonParse(d.treatment, []),
      statistics: safeJsonParse(d.statistics, {})
    }));

    // Calculate risk factor
    const riskFactor = calculateRiskFactor({
      age: parseInt(userData.age) || 0,
      smokingYears: parseInt(userData.smokingYears) || 0,
      cigarettesPerDay: parseInt(userData.cigarettesPerDay) || 0
    });

    // Run diagnosis
    const rawResults = diagnose(selectedSymptoms, parsedDiseases, rules, symptoms);

    // Adjust with risk factor
    const adjustedResults = adjustDiagnosisWithRisk(rawResults, riskFactor);

    // Create summary
    const summary = createDiagnosisSummary(adjustedResults, userData, riskFactor);

    // Save to database if user is logged in
    let diagnosisId = null;
    if (userId) {
      diagnosisId = uuidv4();
      db.prepare(`
        INSERT INTO diagnoses (id, user_id, user_data, selected_symptoms, results, summary)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        diagnosisId,
        userId,
        JSON.stringify(userData),
        JSON.stringify(selectedSymptoms),
        JSON.stringify(adjustedResults),
        JSON.stringify(summary)
      );
    }

    res.json({
      success: true,
      message: 'Diagnosis berhasil diproses',
      data: {
        id: diagnosisId,
        results: adjustedResults,
        summary,
        riskFactor
      }
    });
  } catch (error) {
    console.error('Process diagnosis error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat memproses diagnosis'
    });
  }
};

/**
 * Get diagnosis history for current user
 * GET /api/diagnosis/history
 */
export const getHistory = (req, res) => {
  try {
    const userId = req.user.id;
    const { page = 1, limit = 10 } = req.query;
    const { offset, limit: limitNum, page: pageNum } = getPagination(page, limit);

    const { total } = db.prepare(
      'SELECT COUNT(*) as total FROM diagnoses WHERE user_id = ?'
    ).get(userId);

    const diagnoses = db.prepare(`
      SELECT * FROM diagnoses 
      WHERE user_id = ? 
      ORDER BY created_at DESC 
      LIMIT ? OFFSET ?
    `).all(userId, limitNum, offset);

    // Parse JSON fields
    const parsedDiagnoses = diagnoses.map(d => ({
      id: d.id,
      userData: safeJsonParse(d.user_data, {}),
      selectedSymptoms: safeJsonParse(d.selected_symptoms, []),
      results: safeJsonParse(d.results, []),
      summary: safeJsonParse(d.summary, {}),
      createdAt: d.created_at
    }));

    res.json({
      success: true,
      ...formatPaginationResponse(parsedDiagnoses, total, pageNum, limitNum)
    });
  } catch (error) {
    console.error('Get history error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat mengambil riwayat diagnosis'
    });
  }
};

/**
 * Get diagnosis by ID
 * GET /api/diagnosis/:id
 */
export const getDiagnosisById = (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    const diagnosis = db.prepare(`
      SELECT * FROM diagnoses WHERE id = ? AND user_id = ?
    `).get(id, userId);

    if (!diagnosis) {
      return res.status(404).json({
        success: false,
        message: 'Diagnosis tidak ditemukan'
      });
    }

    res.json({
      success: true,
      data: {
        id: diagnosis.id,
        userData: safeJsonParse(diagnosis.user_data, {}),
        selectedSymptoms: safeJsonParse(diagnosis.selected_symptoms, []),
        results: safeJsonParse(diagnosis.results, []),
        summary: safeJsonParse(diagnosis.summary, {}),
        createdAt: diagnosis.created_at
      }
    });
  } catch (error) {
    console.error('Get diagnosis error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat mengambil data diagnosis'
    });
  }
};

/**
 * Delete diagnosis from history
 * DELETE /api/diagnosis/:id
 */
export const deleteDiagnosis = (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    const existing = db.prepare(
      'SELECT id FROM diagnoses WHERE id = ? AND user_id = ?'
    ).get(id, userId);

    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Diagnosis tidak ditemukan'
      });
    }

    db.prepare('DELETE FROM diagnoses WHERE id = ?').run(id);

    res.json({
      success: true,
      message: 'Riwayat diagnosis berhasil dihapus'
    });
  } catch (error) {
    console.error('Delete diagnosis error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat menghapus diagnosis'
    });
  }
};

/**
 * Get diagnosis statistics (Admin)
 * GET /api/diagnosis/statistics
 */
export const getStatistics = (req, res) => {
  try {
    const { startDate, endDate } = req.query;

    let dateFilter = '';
    const params = [];

    if (startDate) {
      dateFilter += ' AND created_at >= ?';
      params.push(startDate);
    }
    if (endDate) {
      dateFilter += ' AND created_at <= ?';
      params.push(endDate);
    }

    // Total diagnoses
    const { total } = db.prepare(
      `SELECT COUNT(*) as total FROM diagnoses WHERE 1=1 ${dateFilter}`
    ).get(...params);

    // Diagnoses per day (last 30 days)
    const dailyStats = db.prepare(`
      SELECT DATE(created_at) as date, COUNT(*) as count
      FROM diagnoses
      WHERE created_at >= DATE('now', '-30 days') ${dateFilter}
      GROUP BY DATE(created_at)
      ORDER BY date DESC
    `).all(...params);

    // Get all diagnoses for disease distribution
    const allDiagnoses = db.prepare(
      `SELECT summary FROM diagnoses WHERE 1=1 ${dateFilter}`
    ).all(...params);

    // Calculate disease distribution
    const diseaseCount = {};
    allDiagnoses.forEach(d => {
      const summary = safeJsonParse(d.summary, {});
      const primaryDisease = summary.primaryDiagnosis?.disease?.name;
      if (primaryDisease) {
        diseaseCount[primaryDisease] = (diseaseCount[primaryDisease] || 0) + 1;
      }
    });

    // Sort by count
    const diseaseDistribution = Object.entries(diseaseCount)
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count, percentage: ((count / total) * 100).toFixed(1) }));

    res.json({
      success: true,
      data: {
        total,
        dailyStats,
        diseaseDistribution
      }
    });
  } catch (error) {
    console.error('Get statistics error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat mengambil statistik'
    });
  }
};

/**
 * Get all diagnoses (Admin)
 * GET /api/diagnosis/all
 */
export const getAllDiagnoses = (req, res) => {
  try {
    const { page = 1, limit = 20, startDate, endDate } = req.query;
    const { offset, limit: limitNum, page: pageNum } = getPagination(page, limit);

    let whereClause = '1=1';
    const params = [];

    if (startDate) {
      whereClause += ' AND d.created_at >= ?';
      params.push(startDate);
    }
    if (endDate) {
      whereClause += ' AND d.created_at <= ?';
      params.push(endDate);
    }

    const { total } = db.prepare(
      `SELECT COUNT(*) as total FROM diagnoses d WHERE ${whereClause}`
    ).get(...params);

    const diagnoses = db.prepare(`
      SELECT d.*, u.username, u.email
      FROM diagnoses d
      JOIN users u ON d.user_id = u.id
      WHERE ${whereClause}
      ORDER BY d.created_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, limitNum, offset);

    const parsedDiagnoses = diagnoses.map(d => ({
      id: d.id,
      user: {
        id: d.user_id,
        username: d.username,
        email: d.email
      },
      userData: safeJsonParse(d.user_data, {}),
      summary: safeJsonParse(d.summary, {}),
      createdAt: d.created_at
    }));

    res.json({
      success: true,
      ...formatPaginationResponse(parsedDiagnoses, total, pageNum, limitNum)
    });
  } catch (error) {
    console.error('Get all diagnoses error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat mengambil data diagnosis'
    });
  }
};

export default {
  processDiagnosis,
  getHistory,
  getDiagnosisById,
  deleteDiagnosis,
  getStatistics,
  getAllDiagnoses
};
