/**
 * Admin Controller
 * Handles admin-specific operations
 */

import db from '../config/database.js';
import { getPagination, formatPaginationResponse, safeJsonParse } from '../utils/helpers.js';

/**
 * Get admin dashboard statistics
 * GET /api/admin/dashboard
 */
export const getDashboard = (req, res) => {
  try {
    // User statistics
    const userStats = db.prepare(`
      SELECT 
        COUNT(*) as total,
        SUM(CASE WHEN role = 'admin' THEN 1 ELSE 0 END) as admins,
        SUM(CASE WHEN role = 'user' THEN 1 ELSE 0 END) as users,
        SUM(CASE WHEN DATE(created_at) = DATE('now') THEN 1 ELSE 0 END) as today
      FROM users
    `).get();

    // Diagnosis statistics
    const diagnosisStats = db.prepare(`
      SELECT 
        COUNT(*) as total,
        SUM(CASE WHEN DATE(created_at) = DATE('now') THEN 1 ELSE 0 END) as today,
        SUM(CASE WHEN DATE(created_at) >= DATE('now', '-7 days') THEN 1 ELSE 0 END) as thisWeek,
        SUM(CASE WHEN DATE(created_at) >= DATE('now', '-30 days') THEN 1 ELSE 0 END) as thisMonth
      FROM diagnoses
    `).get();

    // Content counts
    const contentStats = {
      symptoms: db.prepare('SELECT COUNT(*) as count FROM symptoms').get().count,
      diseases: db.prepare('SELECT COUNT(*) as count FROM diseases').get().count,
      rules: db.prepare('SELECT COUNT(*) as count FROM rules').get().count,
      education: db.prepare('SELECT COUNT(*) as count FROM education').get().count
    };

    // Recent diagnoses
    const recentDiagnoses = db.prepare(`
      SELECT d.id, d.user_data, d.summary, d.created_at, u.username
      FROM diagnoses d
      JOIN users u ON d.user_id = u.id
      ORDER BY d.created_at DESC
      LIMIT 5
    `).all().map(d => ({
      id: d.id,
      userData: safeJsonParse(d.user_data, {}),
      summary: safeJsonParse(d.summary, {}),
      username: d.username,
      createdAt: d.created_at
    }));

    // Recent users
    const recentUsers = db.prepare(`
      SELECT id, username, email, role, created_at
      FROM users
      ORDER BY created_at DESC
      LIMIT 5
    `).all();

    // Disease distribution (from last 30 days)
    const diagnoses = db.prepare(`
      SELECT summary FROM diagnoses 
      WHERE created_at >= DATE('now', '-30 days')
    `).all();

    const diseaseCount = {};
    diagnoses.forEach(d => {
      const summary = safeJsonParse(d.summary, {});
      const primaryDisease = summary.primaryDiagnosis?.disease?.name;
      if (primaryDisease) {
        diseaseCount[primaryDisease] = (diseaseCount[primaryDisease] || 0) + 1;
      }
    });

    const diseaseDistribution = Object.entries(diseaseCount)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, count]) => ({ name, count }));

    res.json({
      success: true,
      data: {
        users: userStats,
        diagnoses: diagnosisStats,
        content: contentStats,
        recentDiagnoses,
        recentUsers,
        diseaseDistribution
      }
    });
  } catch (error) {
    console.error('Get dashboard error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat mengambil data dashboard'
    });
  }
};

/**
 * Get all users (Admin only)
 * GET /api/admin/users
 */
export const getUsers = (req, res) => {
  try {
    const { role, search, page = 1, limit = 20 } = req.query;
    const { offset, limit: limitNum, page: pageNum } = getPagination(page, limit);

    let query = 'SELECT id, email, username, role, age, gender, created_at, updated_at FROM users WHERE 1=1';
    let countQuery = 'SELECT COUNT(*) as total FROM users WHERE 1=1';
    const params = [];

    if (role) {
      query += ' AND role = ?';
      countQuery += ' AND role = ?';
      params.push(role);
    }

    if (search) {
      query += ' AND (username LIKE ? OR email LIKE ?)';
      countQuery += ' AND (username LIKE ? OR email LIKE ?)';
      const searchTerm = `%${search}%`;
      params.push(searchTerm, searchTerm);
    }

    const { total } = db.prepare(countQuery).get(...params);

    query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
    const users = db.prepare(query).all(...params, limitNum, offset);

    // Get diagnosis count for each user
    const usersWithStats = users.map(user => {
      const { count: diagnosisCount } = db.prepare(
        'SELECT COUNT(*) as count FROM diagnoses WHERE user_id = ?'
      ).get(user.id);
      return { ...user, diagnosisCount };
    });

    res.json({
      success: true,
      ...formatPaginationResponse(usersWithStats, total, pageNum, limitNum)
    });
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat mengambil data users'
    });
  }
};

/**
 * Update user role (Admin only)
 * PUT /api/admin/users/:id/role
 */
export const updateUserRole = (req, res) => {
  try {
    const { id } = req.params;
    const { role } = req.body;

    if (!['user', 'admin'].includes(role)) {
      return res.status(400).json({
        success: false,
        message: 'Role tidak valid'
      });
    }

    // Prevent self-demotion
    if (id === req.user.id && role !== 'admin') {
      return res.status(400).json({
        success: false,
        message: 'Tidak dapat mengubah role diri sendiri'
      });
    }

    const existing = db.prepare('SELECT id FROM users WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'User tidak ditemukan'
      });
    }

    db.prepare('UPDATE users SET role = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(role, id);

    const user = db.prepare(
      'SELECT id, email, username, role, created_at, updated_at FROM users WHERE id = ?'
    ).get(id);

    res.json({
      success: true,
      message: 'Role user berhasil diperbarui',
      data: user
    });
  } catch (error) {
    console.error('Update user role error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat memperbarui role'
    });
  }
};

/**
 * Delete user (Admin only)
 * DELETE /api/admin/users/:id
 */
export const deleteUser = (req, res) => {
  try {
    const { id } = req.params;

    // Prevent self-deletion
    if (id === req.user.id) {
      return res.status(400).json({
        success: false,
        message: 'Tidak dapat menghapus akun sendiri'
      });
    }

    const existing = db.prepare('SELECT id FROM users WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'User tidak ditemukan'
      });
    }

    db.prepare('DELETE FROM users WHERE id = ?').run(id);

    res.json({
      success: true,
      message: 'User berhasil dihapus'
    });
  } catch (error) {
    console.error('Delete user error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat menghapus user'
    });
  }
};

/**
 * Get contact messages (Admin only)
 * GET /api/admin/messages
 */
export const getMessages = (req, res) => {
  try {
    const { isRead, page = 1, limit = 20 } = req.query;
    const { offset, limit: limitNum, page: pageNum } = getPagination(page, limit);

    let query = 'SELECT * FROM contact_messages WHERE 1=1';
    let countQuery = 'SELECT COUNT(*) as total FROM contact_messages WHERE 1=1';
    const params = [];

    if (isRead !== undefined) {
      query += ' AND is_read = ?';
      countQuery += ' AND is_read = ?';
      params.push(isRead === 'true' ? 1 : 0);
    }

    const { total } = db.prepare(countQuery).get(...params);

    query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
    const messages = db.prepare(query).all(...params, limitNum, offset);

    // Get unread count
    const { unread } = db.prepare('SELECT COUNT(*) as unread FROM contact_messages WHERE is_read = 0').get();

    res.json({
      success: true,
      unreadCount: unread,
      ...formatPaginationResponse(messages, total, pageNum, limitNum)
    });
  } catch (error) {
    console.error('Get messages error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat mengambil pesan'
    });
  }
};

/**
 * Mark message as read (Admin only)
 * PUT /api/admin/messages/:id/read
 */
export const markMessageRead = (req, res) => {
  try {
    const { id } = req.params;

    db.prepare('UPDATE contact_messages SET is_read = 1 WHERE id = ?').run(id);

    res.json({
      success: true,
      message: 'Pesan ditandai sudah dibaca'
    });
  } catch (error) {
    console.error('Mark message read error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan'
    });
  }
};

/**
 * Delete message (Admin only)
 * DELETE /api/admin/messages/:id
 */
export const deleteMessage = (req, res) => {
  try {
    const { id } = req.params;

    db.prepare('DELETE FROM contact_messages WHERE id = ?').run(id);

    res.json({
      success: true,
      message: 'Pesan berhasil dihapus'
    });
  } catch (error) {
    console.error('Delete message error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat menghapus pesan'
    });
  }
};

/**
 * Get all diagnoses (Admin only)
 * GET /api/admin/diagnoses
 */
export const getDiagnoses = (req, res) => {
  try {
    const { page = 1, limit = 50, search } = req.query;
    const { offset, limit: limitNum, page: pageNum } = getPagination(page, limit);

    // Get total count first
    const countResult = db.prepare('SELECT COUNT(*) as total FROM diagnoses').get();
    const total = countResult?.total || 0;

    // Get diagnoses with user info
    let diagnoses;
    if (search) {
      diagnoses = db.prepare(`
        SELECT d.*, u.username, u.email 
        FROM diagnoses d
        LEFT JOIN users u ON d.user_id = u.id
        WHERE d.user_data LIKE ? OR u.username LIKE ?
        ORDER BY d.created_at DESC 
        LIMIT ? OFFSET ?
      `).all(`%${search}%`, `%${search}%`, limitNum, offset);
    } else {
      diagnoses = db.prepare(`
        SELECT d.*, u.username, u.email 
        FROM diagnoses d
        LEFT JOIN users u ON d.user_id = u.id
        ORDER BY d.created_at DESC 
        LIMIT ? OFFSET ?
      `).all(limitNum, offset);
    }

    // Parse JSON fields safely
    const formattedDiagnoses = diagnoses.map(d => ({
      id: d.id,
      userId: d.user_id,
      username: d.username || null,
      email: d.email || null,
      userData: safeJsonParse(d.user_data, {}),
      selectedSymptoms: safeJsonParse(d.selected_symptoms, []),
      results: safeJsonParse(d.results, []),
      summary: safeJsonParse(d.summary, {}),
      createdAt: d.created_at
    }));

    res.json({
      success: true,
      ...formatPaginationResponse(formattedDiagnoses, total, pageNum, limitNum)
    });
  } catch (error) {
    console.error('Get diagnoses error:', error);
    res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat mengambil data diagnosis'
    });
  }
};

export default {
  getDashboard,
  getUsers,
  updateUserRole,
  deleteUser,
  getMessages,
  markMessageRead,
  deleteMessage,
  getDiagnoses
};